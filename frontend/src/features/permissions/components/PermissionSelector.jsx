import { catalogue } from '../../roles/rolePolicy.js';
import { useEffect, useRef } from 'react';

function GroupCheckbox({ group, value, disabled, onChange }) {
  const ref = useRef(null);
  const checkedCount = group.permissions.filter((permission) => value.includes(permission.key)).length;
  const allChecked = group.permissions.length > 0 && checkedCount === group.permissions.length;
  const someChecked = checkedCount > 0 && !allChecked;

  useEffect(() => {
    if (ref.current) ref.current.indeterminate = someChecked;
  }, [someChecked]);

  return (
    <label className="checkbox permission-group__all">
      <input
        ref={ref}
        type="checkbox"
        checked={allChecked}
        disabled={disabled}
        onChange={(event) => onChange(group.permissions, event.target.checked)}
      />
      <span>
        Select all {group.label.toLowerCase()}
        {someChecked ? ` (${checkedCount}/${group.permissions.length})` : ''}
      </span>
    </label>
  );
}

/**
 * Grouped checkbox matrix of permission keys.
 * @param {{groups: Array<{resource, label, permissions}>, value: string[], onChange: (next: string[]) => void, disabled?: boolean}} props
 */
export default function PermissionSelector({ groups = [], value = [], onChange, disabled = false }) {
  function toggle(key) {
    if (disabled) return;
    const set = new Set(value);
    if (set.has(key)) set.delete(key);
    else set.add(key);
    onChange(Array.from(set).sort());
  }

  function toggleGroup(permissions, checked) {
    if (disabled) return;
    const set = new Set(value);
    permissions.forEach((permission) => {
      if (checked) set.add(permission.key);
      else set.delete(permission.key);
    });
    onChange(Array.from(set).sort());
  }

  return (
    <div className="permission-groups">
      {groups.map((group, index) => {
        const eligible = group.permissions.filter(p => !p.disabled &&
          catalogue.includes(p.key.includes('.') ? p.key : group.resource + '.' + p.key));
        const groupCount = group.permissions.filter((permission) => value.includes(permission.key)).length;
        return (
          <fieldset
            key={group.resource}
            className="permission-group"
            data-scroll-reveal="item"
            style={{ '--reveal-index': Math.min(index, 6) }}
          >
            <legend className="permission-group__title">
              {group.label}
              <span className="permission-group__count">
                {groupCount}/{group.permissions.length}
              </span>
            </legend>
            <GroupCheckbox
              group={{ ...group, permissions: eligible }}
              value={value}
              disabled={disabled || !eligible.length}
              onChange={toggleGroup}
            />
            <div className="permission-group__items">
              {group.permissions.map((permission) => (
                <label className="checkbox permission-option" key={permission.key}>
                  <input
                    type="checkbox"
                    checked={value.includes(permission.key)}
                    disabled={disabled || !eligible.includes(permission)}
                    onChange={() => toggle(permission.key)}
                  />
                  <span>{permission.label}<small className="permission-key">{permission.key}</small></span>
                </label>
              ))}
            </div>
          </fieldset>
        );
      })}
    </div>
  );
}
