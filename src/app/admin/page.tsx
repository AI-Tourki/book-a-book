import type { Metadata } from "next";
import { AdminPanel } from "@/components/AdminPanel";

export const metadata: Metadata = { title: "Bookings admin", robots: "noindex" };

// Anyone can open this page. The database decides who gets any data.
export default function AdminPage() {
  return <AdminPanel />;
}
