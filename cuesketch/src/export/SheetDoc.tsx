import type { ColumnId, DeskSettings, Palette, Project } from '../model/types';
import { IntensityGraph } from '../review/IntensityGraph';
import { textOn } from '../color/color';
import { COLUMNS, ROLE_SHORT, STAGE_ROLES, feelSummary, sectionLooks, buildRows, cellText, execEntries, fmtTime, palettesUsed, songOffset, visibleRows, barText, type Row } from './desk';
import { intensityText } from '../model/ops';

export type SongRef = { p: Project; index: number; duration: number };

function Swatches({ pal, big }: { pal?: Palette; big?: boolean }) {
  if (!pal) return null;
  return (
    <span className={`sd-sw ${big ? 'big' : ''}`} aria-hidden>
      {pal.colors.map((c, i) => (
        <i key={i} style={{ background: c.hex }} />
      ))}
    </span>
  );
}

function Cell({ col, r, s, desk }: { col: ColumnId; r: Row; s: SongRef; desk: DeskSettings }) {
  if (col === 'palette')
    return (
      <td className="sd-pal">
        <Swatches pal={r.palette} />
        {r.palette?.name}
      </td>
    );
  if (col === 'check') return <td className="sd-check"><span /></td>;
  if (col === 'type')
    return (
      <td>
        {r.color && r.source === 'marker' && <span className="sd-dot" style={{ background: r.color }} />}
        {r.type}
        {r.source === 'marker' && r.role !== 'main' && <span className="sd-role"> {ROLE_SHORT[r.role]}</span>}
      </td>
    );
  return <td className={`sd-${col}`}>{cellText(col, r, s.p, songOffset(desk, s.index), desk.sheet.fps, desk.sheet.columns)}</td>;
}

/** The sheets for one or more songs, as they print. */
export function SheetDoc({ songs, desk, projectTitle }: { songs: SongRef[]; desk: DeskSettings; projectTitle: string }) {
  const parts = desk.sheet.parts;
  const cols = desk.sheet.columns;
  return (
    <div className="sheet-doc">
      {songs.length > 1 && (
        <section className="sd-page">
          <h1>{projectTitle}</h1>
          <p className="sd-sub">Set list · {songs.length} songs · {desk.console}</p>
          <table className="sd-table">
            <thead>
              <tr>
                <th>#</th>
                <th>Song</th>
                <th>Length</th>
                <th>Tempo / key</th>
                <th>Starts at</th>
                <th>Main list</th>
              </tr>
            </thead>
            <tbody>
              {songs.map((s) => (
                <tr key={s.p.songId}>
                  <td>{s.index + 1}</td>
                  <td><b>{s.p.title}</b>{s.p.artist ? ` · ${s.p.artist}` : ''}</td>
                  <td>{fmtTime(s.duration)}</td>
                  <td>{tempoKey(s.p)}</td>
                  <td>{cellText('tc', { t: 0 } as Row, s.p, songOffset(desk, s.index), desk.sheet.fps)}</td>
                  <td>{desk.main.exec} · {s.p.sections.length} cues</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
      {songs.map((s) => {
        const rows = visibleRows(buildRows(s.p, desk), desk);
        const execs = execEntries(s.p, desk);
        const pals = palettesUsed(s.p);
        return (
          <section className="sd-song" key={s.p.songId}>
            <header className="sd-head">
              <div>
                <h1>{s.p.title}</h1>
                <p className="sd-sub">
                  {[songs.length > 1 ? `Song ${s.index + 1} of ${songs.length}` : projectTitle, s.p.artist, fmtTime(s.duration), tempoKey(s.p), desk.console, `Main list ${desk.main.exec}`]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
              </div>
            </header>
            {parts.includes('overview') && (
              <div className="sd-part">
                <h2>Overview</h2>
                <div className="sd-graph">
                  <IntensityGraph project={s.p} duration={s.duration} height={110} />
                  <div className="sd-strip">
                    {s.p.sections.map((x) => (
                      <span key={x.id} style={{ flex: Math.max(0.001, x.end - x.start) }}>
                        {(rows.find((r) => r.id === x.id)?.palette?.colors ?? [{ hex: x.color }]).map((c, i) => (
                          <i key={i} style={{ background: c.hex }} />
                        ))}
                      </span>
                    ))}
                  </div>
                  <div className="sd-labels">
                    {s.p.sections.map((x) => {
                      const r = rows.find((q) => q.id === x.id);
                      return (
                        <span key={x.id} style={{ flex: Math.max(0.001, x.end - x.start) }} title={r?.event}>
                          {r?.cue} {r?.event}
                        </span>
                      );
                    })}
                  </div>
                </div>
                {s.p.notes && <p className="sd-notes">{s.p.notes}</p>}
              </div>
            )}
            {parts.includes('looks') && (
              <div className="sd-part">
                <h2>Looks</h2>
                <div className="sd-feel">
                  <b>Overall feel.</b> {s.p.feel ? <span className="sd-feel-own">{s.p.feel} </span> : null}
                  <span className="sd-feel-auto">{feelSummary(s.p, desk)}</span>
                </div>
                {s.p.sections.length > 0 && (
                  <table className="sd-table sd-looks">
                    <thead>
                      <tr>
                        <th>Cue</th>
                        <th>Section</th>
                        <th>Int.</th>
                        <th>Feel</th>
                        {STAGE_ROLES.map((r) => <th key={r.role}>{r.name}</th>)}
                        <th>Changes and notes</th>
                      </tr>
                    </thead>
                    <tbody>
                      {sectionLooks(s.p, desk).map((l) => (
                        <tr key={l.id}>
                          <td className="sd-cue">{l.cue}</td>
                          <td><b>{l.name}</b><div className="sd-dim">{fmtTime(l.start)}–{fmtTime(l.end)}</div></td>
                          <td className="sd-int"><span className="sd-meter"><i style={{ width: `${Math.max(l.intensity, l.intensityEnd)}%` }} /></span>{intensityText(l)}</td>
                          <td>
                            {[...l.moods, l.motion].filter(Boolean).join(', ') || <span className="sd-dim">—</span>}
                            {l.palette && <div className="sd-dim">{l.palette.name}</div>}
                            {l.themeNotes.length > 0 && <div className="sd-dim">{l.themeNotes.join('; ')}</div>}
                          </td>
                          {STAGE_ROLES.map((r) => (
                            <td key={r.role} className="sd-role-c">
                              {l.colors[r.role] ? (
                                <>
                                  <span className="sd-swatch" style={{ background: l.colors[r.role] }} />
                                  {l.colors[r.role]!.toUpperCase()}
                                </>
                              ) : (
                                <span className="sd-dim">{r.role === 'audience' ? 'dark' : '—'}</span>
                              )}
                            </td>
                          ))}
                          <td>
                            {l.linkedTo && <div>Same look as {l.linkedTo}</div>}
                            {l.changes.map((c, i) => (
                              <div key={i}>
                                {fmtTime(c.t)} {c.label || 'Look change'}
                                {c.palette ? <> → <Swatches pal={c.palette} />{c.palette.name}</> : null}
                              </div>
                            ))}
                            {l.note && <div className="sd-dim">{l.note}</div>}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            )}
            {parts.includes('cues') && (
              <div className="sd-part">
                <h2>Cue sheet</h2>
                {rows.length ? (
                  <table className="sd-table sd-cues">
                    <thead>
                      <tr>{cols.map((c) => <th key={c} className={`sd-${c}`}>{COLUMNS[c].label}</th>)}</tr>
                    </thead>
                    <tbody>
                      {rows.map((r) => (
                        <tr key={r.id} className={r.source === 'section' ? 'sd-sec' : `sd-${r.role}`} style={r.source === 'section' ? { borderLeftColor: r.color } : undefined}>
                          {cols.map((c) => <Cell key={c} col={c} r={r} s={s} desk={desk} />)}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : (
                  <p className="sd-empty">No sections or markers yet.</p>
                )}
              </div>
            )}
            {parts.includes('execs') && (
              <div className="sd-part">
                <h2>Executors</h2>
                <table className="sd-table sd-execs">
                  <thead>
                    <tr><th>Exec</th><th>Name</th><th>Action</th><th>Fade</th><th>What it does</th><th>When</th></tr>
                  </thead>
                  <tbody>
                    {execs.map((e) => (
                      <tr key={e.key}>
                        <td className="sd-exec">{e.exec || (e.role === 'call' ? 'Operator' : '—')}</td>
                        <td>{e.color && <span className="sd-dot" style={{ background: e.color }} />}<b>{e.name}</b></td>
                        <td>{e.action}</td>
                        <td>{e.fade ?? ''}</td>
                        <td>{e.desc}</td>
                        <td className="sd-when">
                          {e.times.length}× · {e.times.slice(0, 24).map((t, i) => { const at = (x: number) => barText(s.p, x) || fmtTime(x); const end = e.ends[i]; return end === undefined ? at(t) : `${at(t)}–${at(end)}`; }).join(', ')}
                          {e.times.length > 24 ? ' …' : ''}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {parts.includes('palettes') && pals.length > 0 && (
              <div className="sd-part">
                <h2>Palettes</h2>
                <div className="sd-cards">
                  {pals.map((pal) => (
                    <div className="sd-card" key={pal.id}>
                      <b>{pal.name}</b>
                      <div className="sd-chips">
                        {pal.colors.map((c, i) => (
                          <div key={i} className="sd-chip" style={{ background: c.hex, color: textOn(c.hex) }}>
                            <span>{c.hex.toUpperCase()}</span>
                            {(c.role || c.name) && <small>{[c.role && ROLE_LABEL[c.role], c.name].filter(Boolean).join(' · ')}</small>}
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}

const ROLE_LABEL = { primary: 'Primary', accent: 'Accent / beams', back: 'Back wash', front: 'Front wash', audience: 'Audience' } as const;

function tempoKey(p: Project): string {
  const a = p.analysis;
  if (!a) return '';
  return [a.bpm ? `${Math.round(a.bpm)} BPM` : '', a.key ?? '', `${p.timeSignature[0]}/${p.timeSignature[1]}`].filter(Boolean).join(' · ');
}
