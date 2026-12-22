import { Suspense } from "react";
import { BookingStatus } from "@/components/BookingStatus";

type Props = {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ tap_id?: string }>;
};

async function BookingDetails({ params, searchParams }: Props) {
  const [{ id }, { tap_id }] = await Promise.all([params, searchParams]);
  // tap_id only means "came back from Tap". It never proves a payment.
  return <BookingStatus id={id} tapId={tap_id} />;
}

export default function BookingPage(props: Props) {
  return (
    <div className="mx-auto flex w-full max-w-lg flex-col gap-6">
      <Suspense fallback={<p>Loading your booking…</p>}>
        <BookingDetails {...props} />
      </Suspense>
    </div>
  );
}
