// Lets the Garage app know Autofill is installed, so it can say so on the Post screen.
document.documentElement.dataset.garageAutofill = chrome.runtime.getManifest().version;
