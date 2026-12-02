'use client';
import React, { forwardRef, useEffect, useState } from 'react';

// A masked field for API keys, secrets and passwords set by an admin.
// Browsers treat <input type="password"> as a login form: they offer saved passwords, "suggest a strong password"
// and "save password?" prompts, and ignore autocomplete="off". Where the browser can mask a plain text field
// (-webkit-text-security: Chrome, Edge, Safari), this renders type="text" with dots instead, so none of those prompts appear.
// Other browsers keep a real password field. Props are the same as <input>; pass type="password" to mask, "text" to reveal.
const SecretInput = forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(function SecretInput(
  { type, style, autoComplete, ...rest },
  ref
) {
  // Server and first client render agree (masked text); browsers that cannot mask fall back to a real password field.
  const [canMask, setCanMask] = useState<boolean>(true);
  useEffect(() => {
    try {
      if (!(typeof CSS !== 'undefined' && typeof CSS.supports === 'function' && CSS.supports('-webkit-text-security', 'disc'))) {
        setCanMask(false);
      }
    } catch (_) {
      setCanMask(false);
    }
  }, []);
  const mask = type === 'password' && canMask;
  const ac = autoComplete && autoComplete !== 'new-password' ? autoComplete : 'off';

  return (
    <input
      ref={ref}
      {...rest}
      type={mask ? 'text' : type}
      autoComplete={ac}
      autoCapitalize="off"
      autoCorrect="off"
      spellCheck={false}
      data-lpignore="true"
      data-1p-ignore="true"
      data-form-type="other"
      style={mask ? ({ ...(style || {}), WebkitTextSecurity: 'disc' } as React.CSSProperties) : style}
    />
  );
});

export default SecretInput;
