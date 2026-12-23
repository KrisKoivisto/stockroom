// Lets the My Garage app know Autofill is installed, so it can say so on the Post screen.
document.documentElement.dataset.myGarageAutofill = chrome.runtime.getManifest().version;
