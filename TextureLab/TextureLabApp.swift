import SwiftUI
import UIKit
@main
struct TextureLabApp: App {
    init() { UIApplication.shared.isIdleTimerDisabled = true }
    var body: some Scene {
        WindowGroup { ContentView().statusBarHidden(true).persistentSystemOverlays(.hidden) }
    }
}
