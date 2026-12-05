import React from 'react';

export interface InputProps extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'prefix'> {
  label?: string;
  error?: string;
  icon?: React.ReactNode;
  prefix?: React.ReactNode;
  actionButton?: React.ReactNode;
}

export const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ label, error, icon, prefix, actionButton, className = '', id, ...props }, ref) => {
    const generatedId = React.useId();
    const inputId = id || generatedId;
    const displayIcon = icon || prefix;
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 5, width: '100%' }}>
        {label && (
          <label
            htmlFor={inputId}
            style={{
              fontSize: 'var(--font-caption)',
              fontWeight: 600,
              color: error ? 'var(--color-danger)' : 'var(--text-secondary)',
            }}
          >
            {label}
          </label>
        )}
        <div style={{ position: 'relative', display: 'flex', alignItems: 'center', width: '100%' }}>
          {displayIcon && (
            <div
              style={{
                position: 'absolute',
                insetInlineStart: 12,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: 'var(--text-muted)',
                pointerEvents: 'none',
              }}
            >
              {displayIcon}
            </div>
          )}
          <input
            id={inputId}
            ref={ref}
            className={`in ${error ? 'animate-shake' : ''} ${className}`}
            {...props}
            style={{
              paddingInlineStart: displayIcon ? 38 : 13,
              paddingInlineEnd: actionButton ? 44 : 13,
              borderColor: error ? 'var(--color-danger)' : undefined,
              ...props.style,
            }}
          />
          {actionButton && (
            <div
              style={{
                position: 'absolute',
                insetInlineEnd: 6,
                display: 'flex',
                alignItems: 'center',
              }}
            >
              {actionButton}
            </div>
          )}
        </div>
        {error && (
          <span
            style={{
              fontSize: 'var(--font-badge)',
              color: 'var(--color-danger-text)',
              fontWeight: 500,
            }}
          >
            {error}
          </span>
        )}
      </div>
    );
  }
);

Input.displayName = 'Input';
export default Input;
