// Siri and Shortcuts for nBOT. Each intent opens the app on Chat with the question
// ready to send (familyagent:///chat?ask=…), so answers and confirmations happen in the app.
import AppIntents
import UIKit

private func openChat(asking question: String) async {
  var parts = URLComponents()
  parts.scheme = "familyagent"
  parts.host = ""
  parts.path = "/chat"
  parts.queryItems = [
    URLQueryItem(name: "ask", value: question),
    URLQueryItem(name: "t", value: String(Int(Date().timeIntervalSince1970 * 1000))),
    URLQueryItem(name: "voice", value: "1"),
  ]
  if let url = parts.url {
    await MainActor.run { UIApplication.shared.open(url) }
  }
}

struct AskNbotIntent: AppIntent {
  static var title: LocalizedStringResource = "Ask nBOT"
  static var description = IntentDescription("Ask your family assistant anything.")
  static var openAppWhenRun: Bool = true

  @Parameter(title: "Question", requestValueDialog: "What would you like to ask?")
  var question: String

  func perform() async throws -> some IntentResult {
    await openChat(asking: question)
    return .result()
  }
}

struct AddToNbotIntent: AppIntent {
  static var title: LocalizedStringResource = "Add to nBOT"
  static var description = IntentDescription("Add a to-do, like milk or the dentist call. You confirm it in the app.")
  static var openAppWhenRun: Bool = true

  @Parameter(title: "To-do", requestValueDialog: "What should I add?")
  var item: String

  func perform() async throws -> some IntentResult {
    await openChat(asking: "Add “\(item)” to my to-dos.")
    return .result()
  }
}

struct TomorrowInNbotIntent: AppIntent {
  static var title: LocalizedStringResource = "What's on tomorrow"
  static var description = IntentDescription("Hear what the family has on tomorrow.")
  static var openAppWhenRun: Bool = true

  func perform() async throws -> some IntentResult {
    await openChat(asking: "What's on tomorrow?")
    return .result()
  }
}

struct NbotShortcuts: AppShortcutsProvider {
  static var appShortcuts: [AppShortcut] {
    AppShortcut(
      intent: AskNbotIntent(),
      phrases: ["Ask \(.applicationName)", "Ask \(.applicationName) a question"],
      shortTitle: "Ask nBOT",
      systemImageName: "sparkles"
    )
    AppShortcut(
      intent: AddToNbotIntent(),
      phrases: ["Add to \(.applicationName)", "Add a to-do in \(.applicationName)"],
      shortTitle: "Add a to-do",
      systemImageName: "checklist"
    )
    AppShortcut(
      intent: TomorrowInNbotIntent(),
      phrases: ["What's on tomorrow in \(.applicationName)", "Ask \(.applicationName) what's on tomorrow"],
      shortTitle: "Tomorrow",
      systemImageName: "calendar"
    )
  }
}
