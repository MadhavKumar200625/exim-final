"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowUpRight, Search } from "lucide-react";

const dateLabel = (date) => {
  if (!date) return "";
  const parsed = new Date(date);
  return Number.isNaN(parsed.getTime())
    ? ""
    : parsed.toLocaleDateString("en", { year: "numeric", month: "short", day: "numeric" });
};

function ArticleMeta({ blog }) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-medium text-slate-500">
      {blog.category && <span className="font-semibold text-[#005b9a]">{blog.category}</span>}
      {dateLabel(blog.publishedAt) && <time dateTime={blog.publishedAt}>{dateLabel(blog.publishedAt)}</time>}
      {blog.author && <span>By {blog.author}</span>}
    </div>
  );
}

export default function BlogBrowser({ blogs }) {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("All topics");
  const categories = ["All topics", ...new Set(blogs.map((blog) => blog.category).filter(Boolean))];
  const normalizedQuery = query.trim().toLowerCase();
  const filteredBlogs = blogs.filter((blog) => {
    const matchesCategory = category === "All topics" || blog.category === category;
    const matchesQuery = !normalizedQuery ||
      `${blog.title} ${blog.excerpt} ${blog.category} ${blog.author}`.toLowerCase().includes(normalizedQuery);
    return matchesCategory && matchesQuery;
  });
  const [featured, ...articles] = filteredBlogs;

  return (
    <section className="mx-auto max-w-7xl px-5 py-10 sm:px-8 sm:py-14 lg:py-16">
      <div className="mb-10 flex flex-col gap-5 border-b border-slate-200 pb-6 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="mb-2 text-xs font-bold uppercase tracking-[0.18em] text-[#ff7a18]">From the journal</p>
          <h2 className="text-2xl font-semibold tracking-tight text-slate-900 sm:text-3xl">Ideas for doing business smarter</h2>
        </div>
        <div className="flex w-full flex-col gap-3 sm:w-auto sm:flex-row">
          <label className="relative sm:w-64">
            <Search aria-hidden="true" className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={17} />
            <span className="sr-only">Search articles</span>
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search articles"
              className="h-11 w-full rounded-lg border border-slate-300 bg-slate-50 pl-10 pr-3 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-[#0067b8] focus:bg-white"
            />
          </label>
          <label>
            <span className="sr-only">Filter by topic</span>
            <select
              value={category}
              onChange={(event) => setCategory(event.target.value)}
              className="h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-700 outline-none focus:border-[#0067b8] sm:min-w-40"
            >
              {categories.map((item) => <option key={item}>{item}</option>)}
            </select>
          </label>
        </div>
      </div>

      {featured ? (
        <>
          <article className="group mb-12 grid overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm transition hover:shadow-[0_18px_40px_rgba(15,52,79,0.12)] md:min-h-[390px] md:grid-cols-2">
            <div className="relative min-h-56 overflow-hidden bg-[#eaf2f8] md:order-2 md:min-h-full">
              {featured.coverImage ? (
                <img src={featured.coverImage} alt={featured.coverImageAlt || featured.title} className="absolute inset-0 h-full w-full object-cover transition duration-500 group-hover:scale-[1.03]" />
              ) : <div aria-hidden="true" className="absolute inset-0 bg-[radial-gradient(circle_at_75%_25%,#ffcfaa_0,transparent_25%),linear-gradient(135deg,#eaf2f8,#c8deed)]" />}
              <div className="absolute inset-0 bg-gradient-to-t from-[#005b9a]/15 to-transparent md:bg-gradient-to-l md:from-transparent md:to-[#005b9a]/10" />
            </div>
            <div className="flex flex-col justify-center p-7 sm:p-10 lg:p-14">
              <div className="mb-5 inline-flex w-fit rounded-full bg-[#fff1e7] px-3 py-1 text-[11px] font-bold uppercase tracking-[0.16em] text-[#005b9a]">Featured article</div>
              <ArticleMeta blog={featured} />
              <h3 className="mt-4 text-3xl font-semibold leading-tight tracking-tight text-slate-950 sm:text-4xl">
                <Link href={`/blogs/${featured.slug}`} className="hover:text-[#005b9a]">
                  <span dangerouslySetInnerHTML={{ __html: featured.titleHtml || featured.title }} />
                </Link>
              </h3>
              {featured.excerptHtml && <div className="mt-4 line-clamp-3 text-sm leading-7 text-slate-600 sm:text-base" dangerouslySetInnerHTML={{ __html: featured.excerptHtml }} />}
              <Link href={`/blogs/${featured.slug}`} className="mt-7 inline-flex w-fit items-center gap-2 text-sm font-semibold text-[#005b9a] transition hover:text-[#ff7a18]">
                Read the story <ArrowUpRight aria-hidden="true" size={17} />
              </Link>
            </div>
          </article>

          <div className="mb-5 flex items-center justify-between">
            <h3 className="text-xl font-semibold tracking-tight text-slate-900">More to explore</h3>
            <p className="text-sm text-slate-500">{filteredBlogs.length} {filteredBlogs.length === 1 ? "article" : "articles"}</p>
          </div>
          {articles.length ? (
            <div className="grid gap-x-7 gap-y-10 sm:grid-cols-2 lg:grid-cols-3">
              {articles.map((blog) => (
                <article key={blog.id || blog.slug} className="group min-w-0">
                  <Link href={`/blogs/${blog.slug}`} className="mb-5 block overflow-hidden rounded-xl bg-[#e5eef4]">
                    {blog.coverImage ? (
                      <img src={blog.coverImage} alt={blog.coverImageAlt || blog.title} className="aspect-[1.7] w-full object-cover transition duration-500 group-hover:scale-[1.035]" />
                    ) : <div className="aspect-[1.7] bg-[radial-gradient(circle_at_75%_25%,#ffcfaa_0,transparent_25%),linear-gradient(135deg,#eaf2f8,#c8deed)]" />}
                  </Link>
                  <ArticleMeta blog={blog} />
                  <h4 className="mt-3 text-xl font-semibold leading-snug tracking-tight text-slate-900 group-hover:text-[#005b9a]">
                    <Link href={`/blogs/${blog.slug}`}><span dangerouslySetInnerHTML={{ __html: blog.titleHtml || blog.title }} /></Link>
                  </h4>
                  {blog.excerptHtml && <div className="mt-2 line-clamp-3 text-sm leading-6 text-slate-600" dangerouslySetInnerHTML={{ __html: blog.excerptHtml }} />}
                  <Link href={`/blogs/${blog.slug}`} className="mt-4 inline-flex items-center gap-1.5 text-sm font-semibold text-[#005b9a] hover:text-[#ff7a18]">
                    Read article <ArrowUpRight aria-hidden="true" size={15} className="transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
                  </Link>
                </article>
              ))}
            </div>
          ) : <p className="rounded-xl border border-dashed border-slate-300 px-5 py-10 text-center text-sm text-slate-500">That’s the latest. Try another topic or search.</p>}
        </>
      ) : (
        <p className="rounded-xl border border-dashed border-slate-300 px-5 py-12 text-center text-sm text-slate-500">No articles match your search.</p>
      )}
    </section>
  );
}
