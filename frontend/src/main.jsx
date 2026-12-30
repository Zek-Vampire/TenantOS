import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './app/App.jsx';
import './styles/variables.css';
import './styles/global.css';
import './styles/premium.css';
import './styles/scroll-motion.css';
import './styles/cinematic-motion.css';

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
