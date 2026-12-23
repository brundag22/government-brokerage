import React from 'react';
import { createRoot } from 'react-dom/client';
import './styles/index.css';
import { I18nProvider } from './lib/i18n.jsx';
import App from './App.jsx';

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <I18nProvider>
      <App />
    </I18nProvider>
  </React.StrictMode>
);
