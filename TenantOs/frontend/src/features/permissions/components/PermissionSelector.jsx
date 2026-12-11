/**
 * Grouped checkbox list of permission keys.
 * @param {{permissions: Array<{key,label,group}>, value: string[], onChange: (next: string[]) => void, disabled?: boolean}} props
 */
export default function PermissionSelector({ permissions = [], value = [], onChange, disabled = false }) {
  const groups = permissions.reduce((acc, permission) => {
    acc[permission.group] = acc[permission.group] || [];
    acc[permission.group].push(permission);
    return acc;
  }, {});

  function toggle(key) {
    if (disabled) return;
    const set = new Set(value);
    if (set.has(key)) set.delete(key);
    else set.add(key);
    onChange(Array.from(set).sort());
  }

  function toggleGroup(groupPermissions, checked) {
    if (disabled) return;
    const set = new Set(value);
    groupPermissions.forEach((permission) => {
      if (checked) set.add(permission.key);
      else set.delete(permission.key);
    });
    onChange(Array.from(set).sort());
  }

  return (
    <div>
      {Object.entries(groups).map(([group, items]) => {
        const allChecked = items.every((item) => value.includes(item.key));
        return (
          <fieldset key={group} className="permission-group" style={{ border: 0, padding: 0, margin: '0 0 16px' }}>
            <legend className="permission-group__title">{group}</legend>
            <label className="checkbox" style={{ marginBottom: 8 }}>
              <input
                type="checkbox"
                checked={allChecked}
                disabled={disabled}
                onChange={(event) => toggleGroup(items, event.target.checked)}
              />
              <span>Select all {group.toLowerCase()}</span>
            </label>
            <div className="permission-group__items">
              {items.map((permission) => (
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
