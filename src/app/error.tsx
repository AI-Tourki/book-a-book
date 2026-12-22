"use client";

export default function ErrorPage() {
  return (
    <div role="alert" className="flex flex-col items-start gap-4">
      <h1 className="heading">Something went wrong</h1>
      <p>We could not load this page.</p>
      <button onClick={() => window.location.reload()} className="button">Reload</button>
    </div>
  );
}
