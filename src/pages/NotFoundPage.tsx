import { Link } from 'react-router-dom';

/**
 * Any path no route matches. Before this existed, <Routes> rendered nothing and the
 * visitor got an empty page with no header and no way back. nginx still answers
 * 200 for every path (it serves index.html), so RouteMeta marks this page noindex.
 */
export function NotFoundPage() {
  return (
    <div className="text-center py-20 px-4">
      <h1 className="text-2xl font-semibold text-neutral-900 dark:text-white">Page not found</h1>
      <p className="mt-2 text-neutral-500 dark:text-white/50">There is nothing at this address.</p>
      <div className="mt-6 flex flex-wrap items-center justify-center gap-4 text-sm">
        <Link to="/explore" className="text-orange-500 dark:text-brand-orange hover:underline">Explore apps</Link>
        <Link to="/developers/docs" className="text-orange-500 dark:text-brand-orange hover:underline">SDK documentation</Link>
        <Link to="/home" className="text-orange-500 dark:text-brand-orange hover:underline">Home</Link>
      </div>
    </div>
  );
}
