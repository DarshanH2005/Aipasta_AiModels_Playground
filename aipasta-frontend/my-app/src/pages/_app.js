import "@/styles/globals.css";
import { MotionConfig } from "motion/react";
import AuthProvider from "../contexts/AuthContext";
import { ToastProvider, ErrorBoundary } from "../shared";

export default function App({ Component, pageProps }) {
  // Dev-only guard: ensure Next dev HMR client can safely read `window.next.router.components`
  // Avoid overwriting existing getters on `window.next` which can throw (observed in some Next dev overlays).
  if (process.env.NODE_ENV === "development" && typeof window !== "undefined") {
    try {
      const isWritable = (obj, prop) => {
        try {
          const desc = Object.getOwnPropertyDescriptor(obj, prop);
          if (!desc) return true;
          return !!desc.writable;
        } catch (e) {
          return false;
        }
      };

      if (typeof window.next === "undefined") {
        try {
          window.next = { router: { components: {} } };
        } catch (e) {
          // Quietly ignore if we cannot define it in this environment
        }
      } else {
        try {
          if (typeof window.next.router === "undefined") {
            if (isWritable(window, "next")) {
              try {
                window.next.router = { components: {} };
              } catch (e) {
                // ignore
              }
            }
          } else if (typeof window.next.router.components === "undefined") {
            if (isWritable(window.next, "router")) {
              try {
                window.next.router.components = {};
              } catch (e) {
                // ignore
              }
            }
          }
        } catch (e) {
          // ignore any errors — dev guard must be non-fatal and silent
        }
      }
    } catch (e) {
      // ignore — keep dev guard silent to avoid noisy logs
    }
  }

  return (
    <MotionConfig reducedMotion="user">
      <ErrorBoundary>
        <AuthProvider>
          <ToastProvider>
            <Component {...pageProps} />
          </ToastProvider>
        </AuthProvider>
      </ErrorBoundary>
    </MotionConfig>
  );
}
