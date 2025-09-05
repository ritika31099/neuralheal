const express = require('express');
const admin = require('firebase-admin');
const path = require('path');
const axios = require('axios'); // Import axios
const jwt = require('jsonwebtoken');
const cookieParser = require('cookie-parser');
const cors = require('cors');

const app = express();

app.use(express.json());
app.use(express.json());
app.use(cookieParser());

// If your frontend runs on a different port/origin, enable CORS:
app.use(cors({
  origin: 'http://localhost:5173', // ← change to your frontend origin, or remove if same-origin
  credentials: true                // allow cookies
}));

const JWT_SECRET = process.env.JWT_SECRET || 'dev-secret-change-this';
const JWT_EXPIRES = '8h'; // token lifetime

// JWT auth middleware
function requireJWT(req, res, next) {
  // read token from HTTP-only cookie
  const token = req.cookies.token;
  if (!token) return res.status(401).json({ success: false, error: 'Unauthorized' });
  try {
    req.user = jwt.verify(token, JWT_SECRET);
    next();
  } catch (e) {
    return res.status(401).json({ success: false, error: 'Invalid/expired token' });
  }
}




const serviceAccount = require('./neuralheal-firebase-adminsdk-fbsvc-dd0384bd17.json'); // Download this from Firebase console

admin.initializeApp({
  credential: admin.credential.cert(serviceAccount)
});

const db = admin.firestore(); // Firestore database handle

// Create and configure the Express app

app.use(express.json()); // Parse JSON bodies automatically
app.use(express.static(path.join(__dirname, 'public')));
// … serve your front-end files from /public (e.g. index.html, script.js)
// --- Existing Booking Endpoint (No changes needed here) ---
app.post('/api/book', async (req, res) => {
  try {
    const { fullName, email, phone, notify } = req.body;
    const docRef = await db.collection('classBookings').add({
      fullName,
      email,
      phone,
      notify,
      createdAt: admin.firestore.FieldValue.serverTimestamp()
    });
    return res.status(201).json({ success: true, id: docRef.id });
  } catch (error) {
    console.error('Error saving booking:', error);
    return res.status(500).json({ success: false, error: error.message });
  }
});

// check bookings

app.get('/api/bookings', async (req, res) => {
  try {
    const snap = await db.collection('classBookings').get(); // no orderBy to avoid index issues
    const bookings = snap.docs.map(d => {
      const x = d.data() || {};
      const createdIso =
        x.createdAt?.seconds ? new Date(x.createdAt.seconds * 1000).toLocaleString() : '';
      return { id: d.id, ...x, createdIso };
    });
    res.json({ success: true, bookings });
  } catch (err) {
    console.error('GET /api/bookings error:', err);
    res.status(500).json({ success: false, error: String(err.message || err) });
  }
});

//user reg
// User Registration
app.post('/api/register', async (req, res) => {
  try {
    const { name, age, gender, phone, email, password } = req.body;

    // Basic validation
    if (!name || !age || !gender || !phone || !email || !password) {
      return res.status(400).json({ success: false, error: 'All fields are required' });
    }

    // Save into Firestore under "users" collection
    const userRef = await db.collection('users').add({
      name,
      age,
      gender,
      phone,
      email,
      password, // ⚠️ NOTE: in real apps, never save raw password! Always hash it.
      createdAt: admin.firestore.FieldValue.serverTimestamp()
    });

    return res.status(201).json({ success: true, id: userRef.id });
  } catch (error) {
    console.error('Error registering user:', error);
    return res.status(500).json({ success: false, error: error.message });
  }
});

// GET /api/doctors/:id/availability?from=YYYY-MM-DD&to=YYYY-MM-DD
app.get('/api/doctors/:id/availability', async (req, res) => {
  try {
    const doctorId = req.params.id;
    const { from, to } = req.query;
    if (!doctorId || !from || !to) return res.status(400).json({ success:false, error:'doctorId, from, to required' });

    const tmplSnap = await db.collection('doctorSlots').where('doctorId','==',doctorId).get();
    const templates = tmplSnap.docs.map(d => ({ id:d.id, ...d.data() }));
    const byDOW = templates.reduce((m,t)=>{ const k=Number(t.dayOfWeek); (m[k] ||= []).push(t); return m; }, {});

    const days = eachDate(from, to);
    const availability = [];

    for (const date of days) {
      const dow = dayOfWeek1to7(date);
      const rules = byDOW[dow] || [];

      const lockSnap = await db.collection('slotLocks')
        .where('doctorId','==',doctorId).where('date','==',date).get();
      const locked = new Set(lockSnap.docs.map(doc => (doc.data().start)));

      const slots = [];
      for (const r of rules) {
        const dur = Number(r.durationMins || 30);
        for (let t = toMin(r.start); t + dur <= toMin(r.end); t += dur) {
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

//helper
function dayNameToDOW(name){
  const n = (name||'').toLowerCase();
  const map = { monday:1,tuesday:2,wednesday:3,thursday:4,friday:5,saturday:6,sunday:7 };
  return map[n] || null;
}
function dowToDayName(dow){
  return ['','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'][dow] || '';
}

// helpers
function eachDate(from, to) {
  const out = []; let d = new Date(from+'T00:00:00'); const end = new Date(to+'T00:00:00');
  for (; d <= end; d.setDate(d.getDate()+1)) out.push(fmtDate(d));
  return out;
}
function fmtDate(d){ const y=d.getFullYear(), m=('0'+(d.getMonth()+1)).slice(-2), da=('0'+d.getDate()).slice(-2); return `${y}-${m}-${da}`; }
function dayOfWeek1to7(iso){ const js=new Date(iso+'T00:00:00').getDay(); return js===0?7:js; }
const toMin=(hhmm)=>{const [h,m]=hhmm.split(':').map(Number);return h*60+m;};
const fromMin=(mins)=>`${String(Math.floor(mins/60)).padStart(2,'0')}:${String(mins%60).padStart(2,'0')}`;
//user login
// POST /api/login  (email + password)
app.post('/api/login', async (req, res) => {
  try {
    const { email, password } = req.body || {};
    if (!email || !password) {
      return res.status(400).json({ success: false, error: 'Email and password required' });
    }

    // 🔎 TODO: replace with your Firestore lookup
    const snap = await db.collection('users').where('email', '==', email).limit(1).get();
    if (snap.empty) return res.status(401).json({ success: false, error: 'User not found' });
    const doc = snap.docs[0];
    const user = { id: doc.id, ...doc.data() };

    // ⚠️ If you still store plain passwords, compare directly (temporary)
    if (user.password !== password) {
      return res.status(401).json({ success: false, error: 'Invalid credentials' });
    }

    // ✅ Create JWT payload (keep it small)
    const payload = { sub: user.id, email: user.email, role: user.role || 'patient' };
    const token = jwt.sign(payload, JWT_SECRET, { expiresIn: JWT_EXPIRES });

    // Set as HTTP-only cookie (frontend cannot read it via JS)
    res.cookie('token', token, {
      httpOnly: true,
      sameSite: 'lax',   // for cross-site over HTTPS use 'none'
      secure: false,     // true in production over HTTPS
      maxAge: 1000 * 60 * 60 * 8 // 8h
    });

    return res.json({ success: true, user: { id: user.id, name: user.name || '', email: user.email, role: user.role || 'patient' } });
  } catch (err) {
    console.error('LOGIN_ERROR', err);
    return res.status(500).json({ success: false, error: 'internal_error' });
  }
});

// Example: who am I?
app.get('/api/me', requireJWT, (req, res) => {
  res.json({ success: true, user: req.user }); // {sub, email, role, iat, exp}
});

//logout
app.post('/api/logout', (req, res) => {
  res.clearCookie('token', { httpOnly: true, sameSite: 'lax', secure: false });
  res.json({ success: true });
});


// Doctor Registration with fee/slot
app.post('/api/doctor/register', async (req, res) => {
  try {
    const { doctor, slots } = req.body || {};
    if (!doctor || !slots || !Array.isArray(slots) || slots.length === 0) {
      return res.status(400).json({ success: false, error: 'doctor and slots are required' });
    }

    // 1) Save doctor details
    const docRef = await db.collection('doctors').add({
      name: doctor.name,
      age: doctor.age,
      email: doctor.email,
      phone: doctor.phone,
      qualification: doctor.qualification,
      speciality: doctor.speciality,
      createdAt: admin.firestore.FieldValue.serverTimestamp()
    });
    const doctorId = docRef.id;

    // 2) Save slots with fee linked by doctorId
    const batch = db.batch();
    slots.forEach(s => {
      const ref = db.collection('doctorSlots').doc();
      batch.set(ref, {
        doctorId,
        day: s.day,
        start: s.start,
        end: s.end,
        fee: s.fee,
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

// GET all doctors (very basic)
app.get('/api/doctors', async (req, res) => {
  try {
    const snap = await db.collection('doctors').get();
    const doctors = snap.docs.map(d => ({
      id: d.id,
      ...d.data()
    }));
    res.json({ success: true, doctors });
  } catch (err) {
    console.error('GET /api/doctors error:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// GET all slots (very basic)
app.get('/api/doctorSlots', async (req, res) => {
  try {
    const snap = await db.collection('doctorSlots').get();
    const doctors = snap.docs.map(d => ({
      id: d.id,
      ...d.data()
    }));
    res.json({ success: true, doctors });
  } catch (err) {
    console.error('GET /api/doctors error:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});


// GET slots for a doctor
app.get('/api/doctors/:id/slots', async (req, res) => {
  try {
    const doctorId = req.params.id;
    const snap = await db
      .collection('doctorSlots')
      .where('doctorId', '==', doctorId)
      .get();

    const slots = snap.docs.map(d => {
      const x = d.data() || {};
      return {
        id: d.id,
        day: x.day,
        start: x.start,   // "HH:MM"
        end: x.end,       // "HH:MM"
        fee: x.fee ?? null
      };
    });

    res.json({ success: true, slots });
  } catch (err) {
    console.error('GET /api/doctors/:id/slots error:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST /api/appointments
// body: { doctorId, patientId, date:'YYYY-MM-DD', start:'HH:MM' }
app.post('/api/appointments', async (req, res) => {
  try {
    const { doctorId, patientId, date, start } = req.body || {};
    if (!doctorId || !patientId || !date || !start)
      return res.status(400).json({ success:false, error:'doctorId, patientId, date, start required' });

    // find matching template for this day to get duration+fee
    const dow = dayOfWeek1to7(date);
    const tmplSnap = await db.collection('doctorSlots').where('doctorId','==',doctorId).where('dayOfWeek','==',dow).get();
    if (tmplSnap.empty) return res.status(400).json({ success:false, error:'No template for that day' });

    // pick the first rule that covers the requested start
    let durationMins = 30, fee = 0, end = null;
    const startMin = toMin(start);
    tmplSnap.forEach(d => {
      const r = d.data();
      if (startMin >= toMin(r.start) && startMin < toMin(r.end)) {
        durationMins = Number(r.durationMins || 30);
        fee = Number(r.fee || 0);
      }
    });
    end = fromMin(startMin + durationMins);

    const lockId = `${doctorId}_${yyyymmdd(date)}_${hhmm(start)}`;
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


// --- NEW Chatbot Proxy Endpoint ---
app.post('/api/chat', async (req, res) => {
  try {
    const { message } = req.body; // Get message from the frontend
    if (!message) {
      return res.status(400).json({ error: 'Message is required' });
    }

    // Forward the message to the Python Flask server
    // (We assume the Flask server is running on port 5001)
    const flaskResponse = await axios.post('http://localhost:5001/chat', {
      message: message
    });

    // Send the chatbot's response back to the frontend
    res.json(flaskResponse.data);

  } catch (error) {
    console.error('Error proxying chat request:', error.message);
    res.status(500).json({ success: false, error: 'Failed to get response from chatbot service.' });
  }
});


const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`Server listening at http://localhost:${PORT}`);
});
