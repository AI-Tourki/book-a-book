import Link from "next/link";
import { Suspense } from "react";
import { BookSpines } from "@/components/BookSpines";
import { formatPrice, listSeries } from "@/lib/series";

async function SeriesList() {
  const series = await listSeries();
  return (
    <ul className="grid gap-x-8 gap-y-12 sm:grid-cols-2">
      {series.map((item) => (
        <li key={item.id}>
          <Link href={`/series/${item.id}`} className="flex flex-col gap-3">
            <BookSpines count={item.book_count} color={item.spine_color} />
            <h2 className="font-serif text-xl">{item.title}</h2>
            <p>{item.author}</p>
            <p>{item.book_count} books, <strong>{formatPrice(item.price)}</strong></p>
          </Link>
        </li>
      ))}
    </ul>
  );
}

export default function HomePage() {
  return (
    <>
      <h1 className="heading">Book the whole series, not just part one.</h1>
      <Suspense fallback={<p className="min-h-dvh">Loading the shelf…</p>}>
        <SeriesList />
      </Suspense>
    </>
  );
}
