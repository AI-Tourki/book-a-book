-- Sample catalogue: the prices are placeholders.
insert into public.series (id, title, author, book_count, description, price, spine_color) values
  ('a-song-of-ice-and-fire', 'A Song of Ice and Fire', 'George R. R. Martin', 5, 'The books behind Game of Thrones. Noble families fight for one throne while winter closes in.', 24.500, '#7a2e2e'),
  ('harry-potter', 'Harry Potter', 'J. K. Rowling', 7, 'A boy learns he is a wizard, and spends seven school years finding out what that costs.', 29.750, '#5b3a6e'),
  ('the-lord-of-the-rings', 'The Lord of the Rings', 'J. R. R. Tolkien', 3, 'A small hobbit carries a dangerous ring across a world at war.', 16.000, '#2f5d4a'),
  ('dune', 'Dune Chronicles', 'Frank Herbert', 6, 'Politics, prophecy and survival on the desert planet everyone wants to own.', 26.250, '#a3561a'),
  ('the-hunger-games', 'The Hunger Games', 'Suzanne Collins', 3, 'The original trilogy. One girl volunteers for a televised fight to the death.', 12.900, '#1f3f5b'),
  ('the-chronicles-of-narnia', 'The Chronicles of Narnia', 'C. S. Lewis', 7, 'Seven journeys through the wardrobe, and other doors, into Narnia.', 18.500, '#7d621b')
on conflict (id) do nothing;
