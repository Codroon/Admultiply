/* A date as the product writes it: 6 Jan 2027.

   A fixed locale and time zone, so the server and the browser write the same
   thing. With the browser's own, a subscriber's renewal date was "Jan 6, 2027"
   on the server and "6 Jan 2027" in a UK browser, and React threw the page's
   first render away over the difference. */
export const day = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
