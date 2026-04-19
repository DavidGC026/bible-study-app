import React from 'react';

/** Pantallas temporales para enlaces del menú lateral. */
function ComingSoon({ title, description }) {
  return (
    <div className="ui-page">
      <div className="glass-card ui-state-card" style={{ maxWidth: '720px' }}>
        <h2 className="text-xl font-bold" style={{ marginBottom: '0.75rem' }}>{title}</h2>
        <p className="text-secondary" style={{ lineHeight: 1.6 }}>{description}</p>
      </div>
    </div>
  );
}

export default ComingSoon;
