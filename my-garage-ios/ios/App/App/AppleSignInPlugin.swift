import Foundation
import Capacitor
import AuthenticationServices
import CryptoKit

/// Sign in with Apple for My Garage.
/// The page calls AppleSignIn.authorize({ nonce }). Apple shows its own sign-in sheet and hands back a signed token
/// (identityToken). The page sends that to /api/apple, which checks Apple's signature.
/// The nonce is a one-time random string the page made. Apple writes its sha256 into the token, so an old token can't be reused.
@objc(AppleSignInPlugin)
public class AppleSignInPlugin: CAPPlugin, CAPBridgedPlugin, ASAuthorizationControllerDelegate, ASAuthorizationControllerPresentationContextProviding {
    public let identifier = "AppleSignInPlugin"
    public let jsName = "AppleSignIn"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "authorize", returnType: CAPPluginReturnPromise)
    ]

    private var pending: CAPPluginCall?

    @objc func authorize(_ call: CAPPluginCall) {
        guard let raw = call.getString("nonce"), !raw.isEmpty else {
            call.reject("No nonce.", "no_nonce")
            return
        }
        DispatchQueue.main.async {
            self.pending?.reject("Another sign-in was opened.", "busy")
            self.pending = call
            let request = ASAuthorizationAppleIDProvider().createRequest()
            request.requestedScopes = []   // My Garage only needs to know it is the same person: no name, no email
            request.nonce = AppleSignInPlugin.sha256Hex(raw)
            let controller = ASAuthorizationController(authorizationRequests: [request])
            controller.delegate = self
            controller.presentationContextProvider = self
            controller.performRequests()
        }
    }

    public func authorizationController(controller: ASAuthorizationController, didCompleteWithAuthorization authorization: ASAuthorization) {
        guard let credential = authorization.credential as? ASAuthorizationAppleIDCredential,
              let data = credential.identityToken,
              let token = String(data: data, encoding: .utf8) else {
            finish { $0.reject("Apple didn't send a sign-in.", "no_token") }
            return
        }
        finish { $0.resolve(["identityToken": token]) }
    }

    public func authorizationController(controller: ASAuthorizationController, didCompleteWithError error: Error) {
        let canceled = (error as? ASAuthorizationError)?.code == .canceled
        finish { $0.reject(error.localizedDescription, canceled ? "canceled" : "failed") }
    }

    public func presentationAnchor(for controller: ASAuthorizationController) -> ASPresentationAnchor {
        return bridge?.viewController?.view.window ?? ASPresentationAnchor()
    }

    private func finish(_ work: (CAPPluginCall) -> Void) {
        guard let call = pending else { return }
        pending = nil
        work(call)
    }

    private static func sha256Hex(_ text: String) -> String {
        return SHA256.hash(data: Data(text.utf8)).map { String(format: "%02x", $0) }.joined()
    }
}
