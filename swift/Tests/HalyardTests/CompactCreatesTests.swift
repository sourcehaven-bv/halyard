import Testing
@testable import Halyard
@testable import HalyardUI

@Test func compactCreationPreservesAlternatives() {
    func create(_ id: ID, _ key: String, primary: Bool = false) -> Action {
        var a = Action(id: id, kind: "open", label: "New", scope: Scope(level: "page"), to: "/form")
        a.props = ["command": .object(["role": .string("create"), "id": .string(key)])]
        if primary { a.weight = "main" } else { a.props?["menu"] = .string("Create") }
        return a
    }
    let menu = [create("alias", "x"), create("different", "y"), create("unspecified", "")]
    #expect(compactCreates(menu).visible.count == 3)
    let result = compactCreates([create("new", "x", primary: true)] + menu)
    #expect(result.visible.map(\.id) == ["new", "unspecified"])
    #expect(result.overflow.map(\.id) == ["different"])
}
