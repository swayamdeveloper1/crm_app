import { Link } from 'react-router-dom';
import Footer from './Footer';

export default function PrivacyPolicy() {
  return (
    <div className="legal-page">
      <header className="legal-page__bar">
        <Link to="/">
          <img src="/swayam-logo.png" alt="" />
          Swayam CRM
        </Link>
        <Link to="/" className="btn btn-outline" style={{ color: '#fff', borderColor: 'rgba(255,255,255,0.45)' }}>Back</Link>
      </header>
      <article className="legal-card">
        <header className="legal-card__header">
          <h1>Privacy Policy</h1>
        </header>
        <div className="legal-card__content">
          <p>
            This software uses cloud services and AI/LLM technologies to process your inputs. Data may be transmitted to external systems for computation.
          </p>
          <p>
            Please avoid submitting sensitive, confidential, or regulated information. The Company and its developers make no guarantees regarding confidentiality, security, accuracy, retention and conclusions of any data processed through AI or cloud components.
          </p>
          <p>
            By using this software, you acknowledge and accept full responsibility for all data you enter, upload, or generate, and agree that the Company is not liable for any loss, misuse, disclosure, or reliance on AI-generated outputs.
          </p>
        </div>
      </article>
      <Footer />
    </div>
  );
}
