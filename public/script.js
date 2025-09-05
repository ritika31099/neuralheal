// Wait until the HTML is fully parsed
document.addEventListener('DOMContentLoaded', () => {
    // 1) Grab the booking form inside .booking-card
    const form = document.querySelector('.booking-card form');
  
    // 2) When the user submits the form...
    form.addEventListener('submit', async e => {
      e.preventDefault();  // ← Prevent the browser from reloading the page
  
      // 3) Read values from the inputs
      const fullName = document.getElementById('fullName').value.trim();
      const email    = document.getElementById('email').value.trim();
      const phone    = document.getElementById('phone').value.trim();
      const notify   = document.getElementById('flexCheckDefault').checked;
  
      // 4) Send a POST request to our Node.js endpoint
      try {
        const resp = await fetch('/api/book', {
          method:  'POST',
          headers: { 'Content-Type': 'application/json' },
          body:    JSON.stringify({ fullName, email, phone, notify })
        });
  
        // 5) Parse the JSON response
        const result = await resp.json();
  
        if (result.success) {
          // 6a) On success: show confirmation and reset form
          alert(`✅ Booked! Your booking ID is ${result.id}`);
          form.reset();
        } else {
          // 6b) If the server responded with success: false
          throw new Error(result.error);
        }
      } catch (err) {
        // 7) Network or server error
        console.error('Booking failed:', err);
        alert(`❌ Booking failed: ${err.message}`);
      }
    });
  });
  