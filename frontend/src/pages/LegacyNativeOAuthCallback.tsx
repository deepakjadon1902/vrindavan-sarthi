import { Link } from 'react-router-dom';

/** Legacy callback page fails closed and never accepts a JWT from its URL. */
const LegacyNativeOAuthCallback = () => (
  <div className="min-h-screen flex items-center justify-center bg-background px-4">
    <div className="max-w-md w-full bg-card border border-border rounded-2xl p-6 text-center">
      <h1 className="font-heading text-xl font-semibold text-foreground">This sign-in link is no longer supported</h1>
      <p className="font-body text-sm text-muted-foreground mt-2">Start Google sign-in again from the app.</p>
      <Link to="/login" className="btn-gold inline-flex px-6 py-2.5 rounded-xl text-sm mt-6">Back to Login</Link>
    </div>
  </div>
);

export default LegacyNativeOAuthCallback;
