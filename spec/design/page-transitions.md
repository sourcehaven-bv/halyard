# Design: page transitions on the web, one control per row on Apple

Status: accepted after one design review (section 6). The wire does not change. The two parts are independent.

## 1. Problem

- The web client replaces a page at once. The user loses sight of the item
  they opened. The Apple client zooms from that item (`Flights.swift`).
- On Apple, a row that opens a page and has more actions draws two controls
  at its trailing edge: a tinted "more" menu and an arrow.

## 2. Page transitions (Lit)

1. The app already keeps the old page on view, inert, until the new page can
   be drawn. The update that swaps the two now runs inside
   `document.startViewTransition`. There is no extra wait for the page.
2. A swap counts when both pages are loaded and neither is gone or failed.
   No transition runs for: a new state of one page, an entry that replaces
   another in place, a task dialog, a region, the first page, and a history
   step the browser already animated (`PopStateEvent.hasUAVisualTransition`).
3. No transition runs either without browser support, with reduced motion, in
   a hidden document, while a modal dialog is open, or when the app is in a
   shadow root, where names do not reach the document.
4. The document fades from its old to its new picture. What did not change,
   such as the menu, the tab bar and a host page, looks still. No layer gets
   a name of its own, so fixed bars keep their place in the stack.
5. Items that pair by `match` (spec 4.5, `pair(old, new, false)`) move from
   their old to their new place. A pair counts only when both elements are
   whole in the free area: the window without the bars that stay. At most
   12 move, and none when an overlay region is open. A component may mark one
   part of its item with `data-hy-pair`, such as the face of a person. Then
   only that part moves, if its proportions are the same. An item without
   such a part moves only when both have the same size, within 1 px, since
   other sizes would stretch its text.
6. The fade takes 200 ms and a move 300 ms: `--hy-turn` and
   `--hy-turn-move`.
7. Lit's `scheduleUpdate` is the hook. It returns a promise that resolves as
   soon as the update is drawn, not when the motion ends, so focus does not
   wait for motion. All other updates keep their timing. The callback then
   waits for components that draw later, at most 100 ms, and names the new
   items.
8. A press, release or click in the app between the swap and its drawing (one frame) is dropped.
   During the motion the browser gives pointer input to the pictures, so it
   reaches no item. A press ends the motion at once.

The app sets `view-transition-name` only while a transition runs, and marks
the root element with the class `hy-turning`. All rules hang on that class.

### Scroll position

The window scrolls the pages, and the client kept one position for all of
them: an item opened from the end of a list opened at its own end. The app
now keeps a position for each stack entry. A new screen starts at the top of
the app, and going back returns to the old position. While it runs, the app
sets `history.scrollRestoration` to `manual`, since the browser would scroll
the old page before its picture is taken. When it stops, the host page gets
its own setting back.

For a reload, the app saves the positions of the stack in its history entry
once scrolling is still for 200 ms. They are numbers beside the keys that
the entry already holds. A page that replaces another in place keeps the
position of the window.

## 3. One control per row (SwiftUI)

A row shows one control at its trailing edge:

- "more" when it has other actions than the one a tap runs, or marks;
- else an arrow when a tap opens a page;
- else nothing.

The control is centred on a row that opens a page, as in a system list, and
at the first line of any other block, which may be long.

"More" in a row is drawn in the secondary colour without a circle, and
without the menu arrow on macOS. Its touch target is at least 44 by 44
points on iOS and does not make the row taller. In a cell beside others it
stays within the row. A tap on the row still opens the page, and the context
menu keeps every action. The content of a row that opens a page has the
button trait, since the arrow is not always there. It gets no accessibility
action of its own: that would take the activation from controls inside it.
The public `ActionMenu` in toolbars and headings keeps its look.

The arrow goes rather than the menu: the arrow only repeats what a tap does,
while the menu may be the only visible way to its actions. The Music app
makes the same choice.

## 4. Threat model

Assets: content of pages the user may no longer read, input that acts on
the item the user meant, and the style and script of the host page.
Attackers: a user who puts text in data that other users see, and a server
that sends odd values. The server is trusted for the content of its pages.

| Threat | Answer |
|---|---|
| A match key or id becomes CSS or a selector. | Names are counters made by the client (`hy-turn-1`). Ids are only compared, or escaped with `CSS.escape`. |
| A page the user lost access to stays on screen. | No transition starts from or to a page that is gone or failed. A running one is skipped when the page on view or a region becomes gone, when the server or token changes, and when the app stops or leaves the document. |
| Input during motion acts on the wrong item. | See rule 8. The pictures keep taking pointer input: with `pointer-events: none` a press would reach the new page under the old picture. |
| Many items or a long page make each step slow. | At most 12 moves, only on screen. `pair` runs once per step. Each page is walked a fixed number of times, however many items pair. The wait for components has a limit. |
| The callback fails and the page stays frozen. | The browser always calls the update callback, also for a skipped transition. An error reaches Lit as before. A component that fails to draw does not stop the turn. Rejections of `ready` and `finished` are handled. Names and class are removed when the motion ends or is replaced. |
| A transition of the host page is cut short. | Accepted: a document runs one transition at a time. The host's rules do not change. |
| Motion makes a user ill. | Reduced motion turns it all off. |
| Keys leak. | Keys are not written to the DOM, a log or a request. |

## 5. Tests

- Unit, with a stand-in for `startViewTransition` that calls back later: which
  swaps run a transition, the cases of rules 2 and 3 except regions, dropped
  input, names set and removed, the limits, a hostile key, a failing callback,
  and scroll positions.
- Browser: journeys in Chromium open an item from a scrolled list and go
  back, press during the motion, expect no unhandled rejection, reload, and
  change between two pages with 6000 paired items.
- Swift: which control a row shows, for each combination.

## 6. Review

One review read the design against the code. It changed the design as
follows: the wait for a page is gone, pictures take input, the main area has
no name, scroll positions are kept, the promise and failure rules are
written down, and the stop conditions have a hook.

A second review read the code. Since then the lookup of items no longer
grows with the number of pairs, the app keeps scroll positions through a
reload, and a gone region ends the motion.
