"use client";

import { Button } from "@/components/button";

export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <main className="mx-auto flex min-h-svh max-w-6xl flex-col items-start justify-center gap-5 px-5 sm:px-8">
      <h1 className="text-3xl font-semibold tracking-tight">Something broke on this page</h1>
      <Button onClick={reset}>Try again</Button>
    </main>
  );
}
