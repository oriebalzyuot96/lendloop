import { clerkMiddleware } from "@clerk/nextjs/server";

// Attaches the Clerk session. It guards nothing on purpose: every Convex
// function checks permissions itself, so a skipped proxy can't leak data.
export default clerkMiddleware();

export const config = {
  matcher: [
    "/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)",
    "/(api|trpc)(.*)",
  ],
};
