// Your web app's Firebase configuration
const firebaseConfig = {
    apiKey: "AIzaSyAA59ZPuzkfrXvFPzcqLqAljSzV-JRi960",
    authDomain: "neuralheal.firebaseapp.com",
    projectId: "neuralheal",
    storageBucket: "neuralheal.firebasestorage.app",
    messagingSenderId: "521187022811",
    appId: "1:521187022811:web:7dab769d9deb01d5abf9fe",
    measurementId: "G-5JVFDFHPYY"
    
  };
  
  // Initialize Firebase
  const app = firebase.initializeApp(firebaseConfig);
  const auth = firebase.auth();
  
  const emailInput = document.getElementById('email');
  const passwordInput = document.getElementById('password');
  const signupButton = document.getElementById('signup');
  const loginButton = document.getElementById('login');
  const logoutButton = document.getElementById('logout');
  const userInfo = document.getElementById('user-info');
  
  // Sign up new users
  signupButton.addEventListener('click', () => {
      const email = emailInput.value;
      const password = passwordInput.value;
      auth.createUserWithEmailAndPassword(email, password)
          .then((userCredential) => {
              console.log("User signed up:", userCredential.user);
          })
          .catch((error) => {
              console.error("Error signing up:", error);
          });
  });
  
  // Log in existing users
  loginButton.addEventListener('click', () => {
      const email = emailInput.value;
      const password = passwordInput.value;
      auth.signInWithEmailAndPassword(email, password)
          .then((userCredential) => {
              console.log("User logged in:", userCredential.user);
          })
          .catch((error) => {
              console.error("Error logging in:", error);
          });
  });
  
  // Log out user
  logoutButton.addEventListener('click', () => {
      auth.signOut().then(() => {
          console.log("User logged out");
      });
  });
  
  // Monitor authentication state
  auth.onAuthStateChanged((user) => {
      if (user) {
          userInfo.textContent = `Welcome, ${user.email}`;
          userInfo.style.display = 'block';
          logoutButton.style.display = 'block';
          signupButton.style.display = 'none';
          loginButton.style.display = 'none';
      } else {
          userInfo.style.display = 'none';
          logoutButton.style.display = 'none';
          signupButton.style.display = 'block';
          loginButton.style.display = 'block';
      }
  });