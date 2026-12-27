import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './style.css';
import { probeProxy } from './net';
import { aplicarTemaInicial } from './temas';

aplicarTemaInicial();

void probeProxy();

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  // Se já havia uma versão instalada, recarrega uma vez quando a nova assumir o controle.
  const hadController = !!navigator.serviceWorker.controller;
  let reloaded = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (hadController && !reloaded) { reloaded = true; location.reload(); }
  });
  window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch(console.error));
}

ReactDOM.createRoot(document.getElementById('root')!).render(<React.StrictMode><App /></React.StrictMode>);
