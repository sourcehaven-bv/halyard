package tui

import "testing"

func TestAdaptiveFrame(t *testing.T) {
	old := Styles
	t.Cleanup(func() { Styles = old })
	for _, light := range []bool{false, true} {
		adaptStyles(light, false, true)
		if Styles.Frame.GetForeground() == Styles.Marker.GetForeground() {
			t.Error("rich palette should distinguish focus from shortcuts")
		}
		adaptStyles(light, false, false)
		if Styles.Frame.GetForeground() != Styles.Marker.GetForeground() {
			t.Error("limited palette should reuse the accent")
		}
		adaptStyles(light, true, false)
		if !Styles.Dim.GetFaint() {
			t.Error("secondary text should remain distinct without colour")
		}
	}
}
