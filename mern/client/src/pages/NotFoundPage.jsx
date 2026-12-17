import { Link } from 'react-router-dom';
import { StatusPanel } from '../components/ui.jsx';
import { useDocumentTitle } from '../hooks.js';

export default function NotFoundPage() {
  useDocumentTitle('Page not found');
  return (
    <section className="section page">
      <div className="container narrow">
        <StatusPanel kind="empty" title="This stop is not on any route." text="The page you asked for does not exist." action={<Link className="button button-primary" to="/">Plan a trip</Link>} />
      </div>
    </section>
  );
}
