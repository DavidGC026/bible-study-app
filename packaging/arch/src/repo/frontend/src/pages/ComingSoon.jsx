import React from 'react';

/** Pantallas temporales para enlaces del menú lateral. */
function ComingSoon({ title, description }) {
  return (
    <div className="glass-card" style={{ padding: '2rem', maxWidth: '720px' }}>
      <h2 className="text-xl font-bold" style={{ marginBottom: '0.75rem' }}>{title}</h2>
      <p className="text-secondary" style={{ lineHeight: 1.6 }}>{description}</p>
    </div>
  );
}

export default ComingSoon;
