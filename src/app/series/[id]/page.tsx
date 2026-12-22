import { notFound } from "next/navigation";
import { Suspense } from "react";
import { BookingForm } from "@/components/BookingForm";
import { BookSpines } from "@/components/BookSpines";
import { formatPrice, getSeries } from "@/lib/series";

type Props = { params: Promise<{ id: string }> };

async function SeriesDetails({ params }: Props) {
  const series = await getSeries((await params).id);
  if (!series) notFound();
  return (
    <div className="grid gap-12 md:grid-cols-2">
      <section className="flex flex-col gap-4">
        <BookSpines count={series.book_count} color={series.spine_color} />
        <h1 className="heading">{series.title}</h1>
        <p>{series.author}, {series.book_count} books</p>
        <p>{series.description}</p>
        <p className="text-xl font-semibold">{formatPrice(series.price)}</p>
      </section>
      <section className="flex flex-col gap-4">
        <h2 className="font-serif text-xl">Where should we send it?</h2>
        <BookingForm seriesId={series.id} />
      </section>
    </div>
  );
}

export default function SeriesPage({ params }: Props) {
  return (
    <Suspense fallback={<p className="min-h-dvh">Loading the set…</p>}>
      <SeriesDetails params={params} />
    </Suspense>
  );
}
