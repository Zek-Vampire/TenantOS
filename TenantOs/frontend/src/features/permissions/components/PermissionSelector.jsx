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
    <div>
      {groups.map((group) => {
        const allChecked = group.permissions.every((permission) => value.includes(permission.key));
        return (
          <fieldset key={group.resource} className="permission-group">
            <legend className="permission-group__title">{group.label}</legend>
            <label className="checkbox permission-group__all">
              <input
                type="checkbox"
                checked={allChecked}
                disabled={disabled}
                onChange={(event) => toggleGroup(group.permissions, event.target.checked)}
              />
              <span>Select all {group.label.toLowerCase()}</span>
            </label>
            <div className="permission-group__items">
              {group.permissions.map((permission) => (
                <label className="checkbox" key={permission.key}>
                  <input
                    type="checkbox"
                    checked={value.includes(permission.key)}
                    disabled={disabled}
                    onChange={() => toggle(permission.key)}
                  />
                  <span>{permission.label}</span>
                </label>
              ))}
            </div>
          </fieldset>
        );
      })}
    </div>
  );
}
