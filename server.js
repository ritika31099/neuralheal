// server.js — NeuralHeal API (CommonJS)

const express = require('express');
const admin = require('firebase-admin');
const path = require('path');
const axios = require('axios');
const jwt = require('jsonwebtoken');
const cookieParser = require('cookie-parser');
const cors = require('cors');

// ---------- App & middleware ----------
const app = express();
app.use(express.json());
app.use(cookieParser());
app.use(cors({
  origin: 'http://localhost:5173', // change/remove if same-origin
  credentials: true
}));
app.use(express.static(path.join(__dirname, 'public')));

// ---------- Firebase Admin ----------
const serviceAccount = require('./neuralheal-firebase-adminsdk-fbsvc-dd0384bd17.json');
if (!admin.apps.length) {
  admin.initializeApp({ credential: admin.credential.cert(serviceAccount) });
}
const db = admin.firestore();

// ---------- JWT helpers ----------
const JWT_SECRET = process.env.JWT_SECRET || 'dev-secret-change-this';
const JWT_EXPIRES = '8h';

function requireJWT(req, res, next) {
  const token = req.cookies.token;
  if (!token) return res.status(401).json({ success: false, error: 'Unauthorized' });
  try {
    req.user = jwt.verify(token, JWT_SECRET);
    next();
  } catch {
    return res.status(401).json({ success: false, error: 'Invalid/expired token' });
  }
}

// ---------- Time/Day helpers (keep ONE copy only) ----------
function eachDate(from, to) {
  const out = [];
  let d = new Date(from + 'T00:00:00');
  const end = new Date(to + 'T00:00:00');
  for (; d <= end; d.setDate(d.getDate() + 1)) out.push(fmtDate(d));
  return out;
}
function fmtDate(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const da = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${da}`;
}
function dayOfWeek1to7(iso) { // Mon=1 ... Sun=7
  const js = new Date(iso + 'T00:00:00').getDay(); // 0..6 (Sun..Sat)
  return js === 0 ? 7 : js;
}
const toMin = (hhmm) => { const [h, m] = String(hhmm).split(':').map(Number); return h * 60 + m; };
const fromMin = (mins) => `${String(Math.floor(mins / 60)).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}`;
const yyyymmdd = (iso) => String(iso).replace(/-/g, '');
const hhmmStr = (hm) => String(hm).replace(':', '');

// Map day name ↔ DOW
function dayNameToDOW(name) {
  const n = (name || '').toLowerCase();
  const map = { monday:1, tuesday:2, wednesday:3, thursday:4, friday:5, saturday:6, sunday:7 };
  return map[n] || null;
}
function dowToDayName(dow) {
  return ['', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'][dow] || '';
}

// ---------- Booking (demo form you already had) ----------
app.post('/api/book', async (req, res) => {
  try {
    const { fullName, email, phone, notify } = req.body;
    const docRef = await db.collection('classBookings').add({
      fullName, email, phone, notify,
      createdAt: admin.firestore.FieldValue.serverTimestamp()
    });
    return res.status(201).json({ success: true, id: docRef.id });
  } catch (error) {
    console.error('Error saving booking:', error);
    return res.status(500).json({ success: false, error: error.message });
  }
});

app.get('/api/bookings', async (req, res) => {
  try {
    const snap = await db.collection('classBookings').get();
    const bookings = snap.docs.map(d => {
      const x = d.data() || {};
      const createdIso = x.createdAt?.seconds ? new Date(x.createdAt.seconds * 1000).toLocaleString() : '';
      return { id: d.id, ...x, createdIso };
    });
    res.json({ success: true, bookings });
  } catch (err) {
    console.error('GET /api/bookings error:', err);
    res.status(500).json({ success: false, error: String(err.message || err) });
  }
});

// ---------- Users: register / login / me / logout ----------
app.post('/api/register', async (req, res) => {
  try {
    const { name, age, gender, phone, email, password } = req.body;
    if (!name || !age || !gender || !phone || !email || !password) {
      return res.status(400).json({ success: false, error: 'All fields are required' });
    }
    const userRef = await db.collection('users').add({
      name, age, gender, phone, email, password, // TODO: hash in real apps
      createdAt: admin.firestore.FieldValue.serverTimestamp()
    });
    return res.status(201).json({ success: true, id: userRef.id });
  } catch (error) {
    console.error('Error registering user:', error);
    return res.status(500).json({ success: false, error: error.message });
  }
});

app.post('/api/login', async (req, res) => {
  try {
    const { email, password } = req.body || {};
    if (!email || !password) return res.status(400).json({ success: false, error: 'Email and password required' });

    const snap = await db.collection('users').where('email', '==', email).limit(1).get();
    if (snap.empty) return res.status(401).json({ success: false, error: 'User not found' });
    const doc = snap.docs[0];
    const user = { id: doc.id, ...doc.data() };

    if (user.password !== password) return res.status(401).json({ success: false, error: 'Invalid credentials' });

    const payload = { sub: user.id, email: user.email, role: user.role || 'patient' };
    const token = jwt.sign(payload, JWT_SECRET, { expiresIn: JWT_EXPIRES });
    res.cookie('token', token, { httpOnly: true, sameSite: 'lax', secure: false, maxAge: 1000 * 60 * 60 * 8 });
    return res.json({ success: true, user: { id: user.id, name: user.name || '', email: user.email } });
  } catch (err) {
    console.error('LOGIN_ERROR', err);
    return res.status(500).json({ success: false, error: 'internal_error' });
  }
});

app.get('/api/me', requireJWT, (req, res) => {
  res.json({ success: true, user: req.user });
});

app.post('/api/logout', (req, res) => {
  res.clearCookie('token', { httpOnly: true, sameSite: 'lax', secure: false });
  res.json({ success: true });
});

// ---------- Doctors & Slots ----------

// Doctor Registration (now also stores dayOfWeek)
app.post('/api/doctor/register', async (req, res) => {
  try {
    const { doctor, slots } = req.body || {};
    if (!doctor || !Array.isArray(slots) || slots.length === 0) {
      return res.status(400).json({ success: false, error: 'doctor and slots are required' });
    }

    // 1) Save doctor
    const docRef = await db.collection('doctors').add({
      name: doctor.name, age: doctor.age, email: doctor.email, phone: doctor.phone,
      qualification: doctor.qualification, speciality: doctor.speciality,
      createdAt: admin.firestore.FieldValue.serverTimestamp()
    });
    const doctorId = docRef.id;

    // 2) Save slots (normalize both day and dayOfWeek)
    const batch = db.batch();
    slots.forEach(s => {
      const ref = db.collection('doctorSlots').doc();
      const dow = dayNameToDOW(s.day); // if your UI sends "Monday", etc.
      batch.set(ref, {
        doctorId,
        day: s.day || (dow ? dowToDayName(dow) : null),   // keep string day too
        dayOfWeek: dow || s.dayOfWeek || null,            // numeric 1..7
        start: s.start,
        end: s.end,
        durationMins: Number(s.durationMins || 30),
        fee: Number(s.fee || 0),
        createdAt: admin.firestore.FieldValue.serverTimestamp()
      });
    });
    await batch.commit();

    return res.json({ success: true, doctorId, slotsSaved: slots.length });
  } catch (err) {
    console.error('Doctor register error:', err);
    return res.status(500).json({ success: false, error: err.message });
  }
});

// List doctors
app.get('/api/doctors', async (req, res) => {
  try {
    const snap = await db.collection('doctors').get();
    const doctors = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    res.json({ success: true, doctors });
  } catch (err) {
    console.error('GET /api/doctors error:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// (Debug) list all slot templates (optional)
// app.get('/debug/doctorSlots', async (req, res) => {
//   const snap = await db.collection('doctorSlots').get();
//   res.json({ items: snap.docs.map(d => ({ id: d.id, ...d.data() })) });
// });

// Slots for a doctor (raw templates — supports day or dayOfWeek)
app.get('/api/doctors/:id/slots', async (req, res) => {
  try {
    const doctorId = req.params.id;
    const snap = await db.collection('doctorSlots').where('doctorId', '==', doctorId).get();
    const slots = snap.docs.map(d => {
      const x = d.data() || {};
      return {
        id: d.id,
        day: x.day || dowToDayName(Number(x.dayOfWeek) || 0),
        dayOfWeek: x.dayOfWeek || (x.day ? dayNameToDOW(x.day) : null),
        start: x.start,
        end: x.end,
        durationMins: Number(x.durationMins || 30),
        fee: Number(x.fee ?? 0)
      };
    });
    res.json({ success: true, slots });
  } catch (err) {
    console.error('GET /api/doctors/:id/slots error:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// Availability for any range (e.g., next 14 days)
app.get('/api/doctors/:id/availability', async (req, res) => {
  try {
    const doctorId = req.params.id;
    const { from, to } = req.query;
    if (!doctorId || !from || !to) return res.status(400).json({ success:false, error:'doctorId, from, to required' });

    // Load templates
    const tmplSnap = await db.collection('doctorSlots').where('doctorId','==',doctorId).get();
    const templates = tmplSnap.docs.map(d => ({ id:d.id, ...d.data() }));

    // Group by DOW (support both dayOfWeek and day)
    const byDOW = {};
    for (const t of templates) {
      let k = Number(t.dayOfWeek);
      if (!k || Number.isNaN(k)) k = dayNameToDOW(t.day);
      if (!k) continue;
      (byDOW[k] ||= []).push(t);
    }

    const days = eachDate(from, to);
    const availability = [];

    for (const date of days) {
      const dow = dayOfWeek1to7(date);
      const rules = byDOW[dow] || [];

      // Current locks for that doctor & date
      const lockSnap = await db.collection('slotLocks')
        .where('doctorId','==',doctorId).where('date','==',date).get();
      const locked = new Set(lockSnap.docs.map(doc => (doc.data().start)));

      // Expand slots
      const slots = [];
      for (const r of rules) {
        const dur = Number(r.durationMins || 30);
        const startMin = toMin(r.start);
        const endMin   = toMin(r.end);
        for (let t = startMin; t + dur <= endMin; t += dur) {
          const startStr = fromMin(t);
          const endStr   = fromMin(t + dur);
          const available = !locked.has(startStr);
          slots.push({ start: startStr, end: endStr, fee: Number(r.fee||0), available });
        }
      }

      availability.push({ date, slots });
    }

    res.json({ success:true, availability });
  } catch (e) {
    console.error('availability error', e);
    res.status(500).json({ success:false, error:e.message });
  }
});

// ---------- Appointments (slotLock technique) ----------
// POST /api/appointments  body: { doctorId, patientId, date:'YYYY-MM-DD', start:'HH:MM' }
app.post('/api/appointments', async (req, res) => {
  try {
    const { doctorId, patientId, date, start } = req.body || {};
    if (!doctorId || !patientId || !date || !start)
      return res.status(400).json({ success:false, error:'doctorId, patientId, date, start required' });

    // Determine duration & fee from templates for that weekday
    const dow = dayOfWeek1to7(date);
    const dayName = dowToDayName(dow);
    const allTmplSnap = await db.collection('doctorSlots').where('doctorId','==',doctorId).get();
    const rules = allTmplSnap.docs
      .map(d => d.data())
      .filter(r => {
        if (r.dayOfWeek) return Number(r.dayOfWeek) === dow;
        if (r.day)       return dayNameToDOW(r.day) === dow;
        return false;
      });

    if (!rules.length) return res.status(400).json({ success:false, error:'No template for that day' });

    const startMin = toMin(start);
    let durationMins = 30, fee = 0;
    for (const r of rules) {
      if (startMin >= toMin(r.start) && startMin < toMin(r.end)) {
        durationMins = Number(r.durationMins || 30);
        fee = Number(r.fee || 0);
        break;
      }
    }
    const end = fromMin(startMin + durationMins);

    const lockId = `${doctorId}_${yyyymmdd(date)}_${hhmmStr(start)}`;
    const lockRef = db.collection('slotLocks').doc(lockId);
    const apptRef = db.collection('appointments').doc();

    await db.runTransaction(async (tx) => {
      const lockSnap = await tx.get(lockRef);
      if (lockSnap.exists) throw new Error('Slot already taken');

      // 1) create lock
      tx.set(lockRef, {
        doctorId, date, start, end, fee,
        status: 'held',
        patientId,
        createdAt: admin.firestore.FieldValue.serverTimestamp()
      });

      // 2) create appointment
      tx.set(apptRef, {
        doctorId, patientId, date, start, end, fee,
        status: 'confirmed',
        createdAt: admin.firestore.FieldValue.serverTimestamp()
      });

      // 3) finalize lock
      tx.update(lockRef, { status: 'booked', appointmentId: apptRef.id });
    });

    res.json({ success:true, appointmentId: apptRef.id });
  } catch (e) {
    const msg = e && e.message ? e.message : String(e);
    if (msg.includes('Slot already taken')) return res.status(409).json({ success:false, error:'Slot already taken' });
    console.error('book error', e);
    res.status(500).json({ success:false, error: msg });
  }
});

// Cancel appointment (frees the lock)
app.post('/api/appointments/:id/cancel', async (req, res) => {
  try {
    const apptId = req.params.id;
    const apptDoc = await db.collection('appointments').doc(apptId).get();
    if (!apptDoc.exists) return res.status(404).json({ success:false, error:'Not found' });

    const a = apptDoc.data();
    const lockId = `${a.doctorId}_${yyyymmdd(a.date)}_${hhmmStr(a.start)}`;
    const lockRef = db.collection('slotLocks').doc(lockId);

    await db.runTransaction(async (tx) => {
      tx.update(db.collection('appointments').doc(apptId), { status: 'cancelled' });
      tx.delete(lockRef); // frees slot
    });

    res.json({ success:true });
  } catch (e) {
    console.error('cancel error', e);
    res.status(500).json({ success:false, error:e.message });
  }
});

// ---------- Chatbot proxy (unchanged) ----------
app.post('/api/chat', async (req, res) => {
  try {
    const { message } = req.body;
    if (!message) return res.status(400).json({ error: 'Message is required' });
    const flaskResponse = await axios.post('http://localhost:5001/chat', { message });
    res.json(flaskResponse.data);
  } catch (error) {
    console.error('Error proxying chat request:', error.message);
    res.status(500).json({ success: false, error: 'Failed to get response from chatbot service.' });
  }
});

// ---------- Start server ----------
const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`Server listening at http://localhost:${PORT}`);
});