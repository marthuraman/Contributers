import Link from "next/link";

export default function NotFound() {
  return (
    <main className="mx-auto flex min-h-svh max-w-6xl flex-col items-start justify-center gap-5 px-5 sm:px-8">
      <h1 className="text-3xl font-semibold tracking-tight">This page doesn’t exist</h1>
      <Link href="/" className="font-medium underline underline-offset-4">
        Go to the ledger
      </Link>
    </main>
  );
}
