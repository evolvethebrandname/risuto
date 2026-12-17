// Risuto settings. Safe to publish: a Spotify Client ID is not a secret.
// To turn on Spotify playback, create an app at https://developer.spotify.com/dashboard,
// add this site's address as a Redirect URI, and paste the Client ID below.
// The Firebase settings below are also safe to publish: they only identify the project.
// The data is protected by the security rules in firestore.rules.
window.RISUTO_CONFIG = {
  spotifyClientId: "",
  firebase: {
    apiKey: "AIzaSyDgLHf2OIdmHGfVC3j8XNqKSUSovw9AvFA",
    authDomain: "risuto-667b6.firebaseapp.com",
    projectId: "risuto-667b6",
    storageBucket: "risuto-667b6.firebasestorage.app",
    messagingSenderId: "696267294038",
    appId: "1:696267294038:web:787498e5ec1fab546c42f7"
  },
  years: [2003, 2004, 2005, 2006, 2007, 2008, 2009, 2010, 2011, 2012, 2013]
};
