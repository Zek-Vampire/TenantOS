import Icon from '../../../components/Icon.jsx';
import { DASHBOARD_WIDGETS, moveWidget, toggleWidget } from '../preferences.js';

const GROUPS = [
  { column: 'main', label: 'Main column' },
  { column: 'side', label: 'Side column' },
];

/**
 * Accessible layout editor: checkbox visibility and move up/down buttons.
 * No drag gesture is required. Required widgets cannot be hidden.
 */
export default function DashboardLayoutEditor({ preferences, onChange, onReset, onDone }) {
  const hidden = new Set(preferences.hidden);
  const pinned = DASHBOARD_WIDGETS.filter((widget) => widget.column === 'pinned');

  return (
    <section className="card layout-editor" aria-labelledby="layout-editor-title">
      <div className="card__head">
        <div>
          <h3 id="layout-editor-title" className="card__title">Edit layout</h3>
          <p className="card__subtitle">
            Show, hide or reorder optional widgets. Changes are saved in this browser for this
            workspace and account only.
          </p>
        </div>
        <div className="layout-editor__actions">
          <button type="button" className="btn btn--ghost btn--sm" onClick={onReset}>
            Reset to default layout
          </button>
          <button type="button" className="btn btn--sm" onClick={onDone}>
            Done
          </button>
        </div>
      </div>

      <p className="layout-editor__pinned">
        <Icon name="lock" size={13} />
        Always shown: {pinned.map((widget) => widget.title).join(', ')}
      </p>

      {GROUPS.map(({ column, label }) => {
        const ids = preferences.columns[column] || [];
        return (
          <div className="layout-editor__group" key={column}>
            <h4 className="layout-editor__group-title">{label}</h4>
            <ol className="layout-list">
              {ids.map((id, index) => {
                const widget = DASHBOARD_WIDGETS.find((item) => item.id === id);
                if (!widget) return null;
                return (
                  <li className="layout-list__item" key={id}>
                    <label className="layout-list__label">
                      <input
                        type="checkbox"
                        checked={!hidden.has(id)}
                        disabled={widget.required}
                        onChange={(event) => onChange(toggleWidget(preferences, id, event.target.checked))}
                      />
                      <span>{widget.title}</span>
                      {widget.required ? <span className="layout-list__tag">Required</span> : null}
                      {widget.permission ? <span className="layout-list__tag">Needs permission</span> : null}
                    </label>
                    <div className="layout-list__buttons">
                      <button
                        type="button"
                        className="btn btn--ghost btn--sm"
                        disabled={index === 0}
                        aria-label={`Move ${widget.title} up`}
                        onClick={() => onChange(moveWidget(preferences, id, 'up'))}
                      >
                        Up
                      </button>
                      <button
                        type="button"
                        className="btn btn--ghost btn--sm"
                        disabled={index === ids.length - 1}
                        aria-label={`Move ${widget.title} down`}
                        onClick={() => onChange(moveWidget(preferences, id, 'down'))}
                      >
                        Down
                      </button>
                    </div>
                  </li>
                );
              })}
            </ol>
          </div>
        );
      })}
    </section>
  );
}
