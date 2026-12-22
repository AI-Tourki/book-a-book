import { supabase } from "./supabase";

export type Series = {
  id: string;
  title: string;
  author: string;
  book_count: number;
  description: string;
  price: number;
  spine_color: string;
};

export const formatPrice = (amount: number) => `${amount.toFixed(3)} KWD`;

export async function listSeries(): Promise<Series[]> {
  const { data, error } = await supabase.from("series").select("*").order("title");
  if (error) throw error;
  return data;
}

export async function getSeries(id: string): Promise<Series | null> {
  const { data, error } = await supabase.from("series").select("*").eq("id", id).maybeSingle();
  if (error) throw error;
  return data;
}
