import { clerkMiddleware } from "@clerk/nextjs/server";

// Clerk only attaches the session here. Access is checked in each page and server action
// (requireUser / actionUser), and the machine endpoints (/api/presence, /api/usage,
// /api/slack/interactions, /api/cron/escalate) authenticate with their own keys/signatures.
export default clerkMiddleware();

export const config = {
  matcher: [
    // Skip Next.js internals and all static files (incl. the .mjs hook scripts), unless found in search params
    "/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|mjs|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)",
    // Always run for API routes
    "/(api|trpc)(.*)",
    // Always run for Clerk-specific frontend API routes
    "/__clerk/(.*)",
  ],
};
