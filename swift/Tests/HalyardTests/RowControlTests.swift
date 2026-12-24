import Testing

@testable import Halyard
@testable import HalyardUI

/// A row shows one control at its trailing edge.
struct RowControlTests {
    private let action = Action(id: "done", kind: "submit", label: "Done", scope: Scope(level: "block"))

    @Test func theMenuGoesBeforeTheArrow() {
        #expect(RowControl(more: [action], marks: [], opens: true) == .menu)
        #expect(RowControl(more: [action], marks: [], opens: false) == .menu)
    }

    @Test func marksGetTheMenuToo() {
        let mark = Mark(id: "m", start: 0, end: 1, label: "M")
        #expect(RowControl(more: [], marks: [mark], opens: true) == .menu)
        #expect(RowControl(more: [], marks: [mark], opens: false) == .menu)
    }

    @Test func aRowThatOnlyOpensShowsTheArrow() {
        #expect(RowControl(more: [], marks: [], opens: true) == .arrow)
    }

    @Test func aRowWithoutActionsShowsNothing() {
        #expect(RowControl(more: [], marks: [], opens: false) == nil)
    }
}
