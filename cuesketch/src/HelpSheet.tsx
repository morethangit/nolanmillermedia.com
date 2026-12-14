import { Sheet } from './Sheet';

const KEYS: [string, string][] = [
  ['Space', 'Play / pause'],
  ['M', 'Mark (on the active layer); on an effect layer, start and end a span'],
  ['Type after M', 'Label the marker you just made; Enter or Esc to get back to marking'],
  ['S', 'Split the section at the playhead'],
  ['P', 'Split the palette lane at the playhead'],
  ['[  ]', 'Previous / next marker'],
  ['← →', 'Back / forward 5 s (Shift: 1 s)'],
  ['Home', 'Back to the start'],
  ['L', 'Loop the selection'],
  ['Shift-drag', 'Select a range on the waveform'],
  ['Alt-drag', 'Move without snapping'],
  ['1–9', "Apply the song's palettes (to the selected palette stretch or hit, else where the playhead is)"],
  ['Shift 1–9', 'Pick the marker layer (Shift 0: Markers)'],
  ['+  −  0', 'Zoom in, out, fit'],
  ['Delete', 'Delete the selected section edge, marker or palette split'],
  ['Esc', 'Deselect'],
  ['⌘Z  ⇧⌘Z', 'Undo / redo'],
  ['⌘S  ⇧⌘S', 'Save / save as'],
  ['⌘P', 'Export sheets'],
  ['PgUp PgDn', 'Previous / next song in the project'],
  ['?', 'This sheet'],
];

/** Shortcuts and a short how-to. */
export function HelpSheet(props: { open: boolean; onClose: () => void; onReport: () => void }) {
  return (
    <Sheet open={props.open} onClose={props.onClose} title="Shortcuts and help">
      <ol className="howto">
        <li>
          <strong>Check the grid.</strong> CueSketch detects the tempo; tap “Beat 1 is here” on a downbeat so bars line up.
        </li>
        <li>
          <strong>Split into sections.</strong> Press S at the start of each part, then pick Verse, Chorus… in the inspector.
        </li>
        <li>
          <strong>Mark the moments.</strong> Tap Mark on hits while it plays. Give each recurring cue its own layer; stems help
          you hear them.
        </li>
        <li>
          <strong>Give each part a look.</strong> Drag each section's intensity line (start and end points make builds), add themes, and pick palettes in their own lane: one for the whole song, split with P where it changes.
        </li>
        <li>
          <strong>Export for the desk.</strong> Cue sheets, executor lists, CSV, MIDI and timecode.
        </li>
      </ol>
      <table className="keys">
        <caption className="muted small">Keyboard</caption>
        <tbody>
          {KEYS.map(([k, what]) => (
            <tr key={k}>
              <th scope="row">
                <kbd>{k}</kbd>
              </th>
              <td>{what}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="row">
        <button className="btn report-btn" onClick={props.onReport}>
          Report a bug or suggest an idea
        </button>
      </p>
      <p className="note">On a phone: tap a section, marker or palette stretch to edit it, tap a stem lane to turn it on or off, tap a marker row to mark on it, drag to scroll, pinch to zoom, long-press to select a range.</p>
    </Sheet>
  );
}
