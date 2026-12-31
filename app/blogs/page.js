import BlogBrowser from "./BlogBrowser";
import { getBlogs } from "@/lib/blogs";

export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";

export const metadata = {
  title: "Trade Data Blog | Import Export Insights and Guides",
  description: "Guides, market trends and HS code insights for exporters and importers. Learn how to use trade data to find buyers and suppliers.",
  alternates: { canonical: "https://eximtradedata.com/blogs" },
};

export default async function BlogsPage() {
  const blogs = await getBlogs();

  return (
    <main className="min-h-screen bg-[#fbfcfd] pt-16">
      <header className="relative isolate overflow-hidden border-b border-slate-200 bg-[#f1f6fa] text-slate-900">
        <div aria-hidden="true" className="absolute -right-28 -top-40 -z-10 h-[34rem] w-[34rem] rounded-full border border-[#005b9a]/10 shadow-[0_0_0_70px_rgba(0,91,154,0.025),0_0_0_140px_rgba(0,91,154,0.02)]" />
        <div className="mx-auto max-w-7xl px-5 py-14 sm:px-8 sm:py-20 lg:py-24">
          <div className="max-w-4xl">
            <div className="mb-6 flex items-center gap-3 text-xs font-bold uppercase tracking-[0.2em] text-[#005b9a]">
              <span className="h-px w-9 bg-[#ff7a18]" /> Exim Trade Data Journal
            </div>
            <h1 className="max-w-3xl text-4xl font-semibold leading-[1.08] tracking-tight sm:text-6xl">
              Trade insights for your <span className="text-[#005b9a]">next move.</span>
            </h1>
            <div className="mt-6 flex flex-col gap-6 sm:flex-row sm:items-end sm:justify-between">
              <p className="max-w-2xl text-base leading-7 text-slate-600 sm:text-lg sm:leading-8">
                Practical guides, market trends and trade data expertise for exporters, importers and analysts.
              </p>
              <p className="shrink-0 text-sm text-slate-500"><span className="mr-2 text-2xl font-semibold text-slate-900">{String(blogs.length).padStart(2, "0")}</span> published articles</p>
            </div>
          </div>
        </div>
      </header>
      <BlogBrowser blogs={blogs} />
    </main>
  );
}
