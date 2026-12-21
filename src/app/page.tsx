// src/app/page.tsx
import Finder from "@/components/Finder";

export default function Home() {
  return (
    <>
      <section className="intro" aria-labelledby="page-title">
        <h1 id="page-title">Find open jobs straight from the employers.</h1>
        <p className="intro__lede">
          Search thousands of openings by title, skills, distance, remote, and pay. The jobs come from companies&apos; own job boards, from USAJOBS (the US
          federal job site), from the remote-job sites Remotive and Himalayas, and from thousands of other job sites through Jooble. You apply on each employer&apos;s site. Your search, saved jobs, and applications stay in this browser.
        </p>
      </section>
      <Finder />
    </>
  );
}
