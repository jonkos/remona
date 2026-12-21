import React from 'react';
import { createRoot } from 'react-dom/client';
import 'sonner/dist/styles.css';
import { App } from './App';

// iOS Safari only applies :active while a touch listener exists.
document.addEventListener('touchstart', () => {}, { passive: true });

createRoot(document.getElementById('root')!).render(<App />);
