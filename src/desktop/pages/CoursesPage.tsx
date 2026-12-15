import React, { useEffect, useMemo, useState } from "react";
import { X, Clock, BookOpen, CheckCircle2 } from "lucide-react";

type CourseStatus = "all" | "in_progress" | "done";

interface Course {
  id: string;
  title: string;
  level: string;
  topic: string;
  duration: string;
  status: CourseStatus;
  summary: string;
  lessons: string[];
}

const STORAGE_KEY = "yunix.courses.v1";

const DEFAULT_COURSES: Course[] = [
  {
    id: "course-market-structure",
    title: "Market Structure & Liquidity Mapping",
    level: "Advanced",
    topic: "Price Action & ICT",
    duration: "1.7h",
    status: "all",
    summary: "Identify liquidity sweeps, market structure shifts, high-probability entry zones, and multi-timeframe narrative.",
    lessons: [
      "Session Highs & Lows Liquidity Draws",
      "Market Structure Shifts vs. Pullbacks",
      "Aligning 1H/4H Bias with Execution Timeframes",
    ],
  },
  {
    id: "course-execution",
    title: "Professional Execution & Risk Sizing",
    level: "Intermediate",
    topic: "Execution",
    duration: "1.2h",
    status: "in_progress",
    summary: "Standardize entries, stop placement, partialing, and drawdown protection across prop and personal accounts.",
    lessons: [
      "Fixed Risk vs. Volatility-Adjusted Sizing",
      "Managing Open Positions Around News & Sessions",
      "Post-Session Review & Rule Discipline",
    ],
  },
  {
    id: "course-fx-foundations",
    title: "Introduction to FX & Gold Markets",
    level: "Beginner",
    topic: "Trading Basics",
    duration: "1.7h",
    status: "done",
    summary: "Core mechanics of pips, spreads, sessions, order types, and journaling discipline.",
    lessons: [
      "How Pairs, Pips & Pip Value Work",
      "London, New York & Asian Session Dynamics",
      "Building a Clean Trade Journal Habit",
    ],
  },
];

function loadCourses(): Course[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_COURSES;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return DEFAULT_COURSES;
    // merge with defaults by id to keep new default lessons if missing
    const byId = new Map((parsed as Array<Record<string, unknown>>).filter((c) => c && typeof c.id === "string").map((c) => [String(c.id), c]));
    return DEFAULT_COURSES.map((d) => {
      const saved = byId.get(d.id);
      if (!saved) return d;
      const status: CourseStatus = saved.status === "in_progress" || saved.status === "done" ? saved.status : "all";
      const progress = typeof saved.progress === "number" ? Math.max(0, Math.min(100, saved.progress)) : undefined;
      return { ...d, status, ...(progress != null ? { progress } : {}) } as Course & { progress?: number };
    });
  } catch {
    return DEFAULT_COURSES;
  }
}

function saveCourses(courses: Course[]) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(courses));
}

function statusLabel(s: CourseStatus) {
  if (s === "in_progress") return "In Progress";
  if (s === "done") return "Done";
  return "Not started";
}

function progressFor(course: Course & { progress?: number }): number {
  const p = (course as unknown as { progress?: unknown }).progress; if (typeof p === "number") return p;
  if (course.status === "done") return 100;
  if (course.status === "in_progress") return 35;
  return 0;
}

export default function CoursesPage() {
  const [courses, setCourses] = useState<(Course & { progress?: number })[]>(() => loadCourses() as (Course & { progress?: number })[]);
  const [filter, setFilter] = useState<"all" | "in_progress" | "done">("all");
  const [activeCourseId, setActiveCourseId] = useState<string | null>(null);
  const [lessonChecks, setLessonChecks] = useState<Record<string, boolean>>({});

  useEffect(() => { saveCourses(courses); }, [courses]);

  const filtered = useMemo(() => {
    if (filter === "all") return courses;
    return courses.filter((c) => c.status === filter);
  }, [courses, filter]);

  const activeCourse = courses.find((c) => c.id === activeCourseId) ?? null;

  const openCourse = (id: string) => {
    setActiveCourseId(id);
    setLessonChecks({});
    setCourses((prev) => prev.map((c) => c.id === id && c.status === "all" ? { ...c, status: "in_progress", progress: (c as { progress?: number }).progress ?? 10 } : c));
  };

  const setCourseStatus = (id: string, status: CourseStatus) => {
    setCourses((prev) => prev.map((c) => {
      if (c.id !== id) return c;
      const progress = status === "done" ? 100 : status === "in_progress" ? Math.max(10, progressFor(c)) : 0;
      return { ...c, status, progress };
    }));
  };

  const toggleLesson = (idx: number) => {
    if (!activeCourse) return;
    const next = { ...lessonChecks, [idx]: !lessonChecks[idx] };
    setLessonChecks(next);
    const total = activeCourse.lessons.length || 1;
    const done = Object.values(next).filter(Boolean).length;
    const pct = Math.round((done / total) * 100);
    setCourses((prev) => prev.map((c) => {
      if (c.id !== activeCourse.id) return c;
      const status: CourseStatus = pct >= 100 ? "done" : pct > 0 ? "in_progress" : "in_progress";
      return { ...c, status, progress: Math.max(progressFor(c), pct) };
    }));
  };

  return (
    <div className="page ynx-accounts-page">
      <header className="ynx-acc-header">
        <div>
          <h1 className="page-title">Courses</h1>
          <p className="ynx-acc-subtitle">Structured trading modules, execution playbooks, and progress tracking.</p>
        </div>
      </header>

      <div className="ynx-filter-tabs" id="ynxCourseFilterTabs">
        {([
          { key: "all", label: "All" },
          { key: "in_progress", label: "In Progress" },
          { key: "done", label: "Done" },
        ] as const).map((t) => (
          <button key={t.key} type="button" className={`ynx-tab-pill ${filter === t.key ? "is-active" : ""}`} onClick={() => setFilter(t.key)}>{t.label}</button>
        ))}
      </div>

      <div className="ynx-grid-3">
        {filtered.map((c) => {
          const p = progressFor(c);
          const action = c.status === "done" ? "Review" : c.status === "in_progress" ? "Continue" : "Start Course";
          return (
            <article key={c.id} className="ynx-dark-card ynx-course-card">
              <div className="ynx-card-content" style={{ gap: 10 }}>
                <div className="ynx-course-top">
                  <span className="ynx-course-badge">{c.level}</span>
                  <span className="ynx-muted-sm ynx-course-meta"><Clock size={12} /> {c.duration}</span>
                </div>
                <div className="ynx-course-topic">{c.topic}</div>
                <div className="ynx-acc-name">{c.title}</div>
                <p className="ynx-muted-p">{c.summary}</p>
                <div className="ynx-course-progress-row">
                  <div className="ynx-course-progress-bar"><div className="ynx-course-progress-fill" style={{ width: `${p}%` }} /></div>
                  <span className="ynx-muted-sm">{p}%</span>
                </div>
                <div className="ynx-card-foot-row">
                  <span className={`ynx-course-status ${c.status === "done" ? "is-done" : c.status === "in_progress" ? "is-progress" : ""}`}>{statusLabel(c.status)}</span>
                  <div className="ynx-card-actions">
                    {c.status !== "done" ? <button type="button" className="ynx-btn-ghost" onClick={() => setCourseStatus(c.id, "done")}>Mark done</button> : null}
                    <button type="button" className="ynx-btn-light" onClick={() => openCourse(c.id)}>{action}</button>
                  </div>
                </div>
              </div>
            </article>
          );
        })}
      </div>

      {activeCourse ? (
        <div className="ynx-modal-backdrop" role="dialog" aria-modal="true" aria-label="Course reader" onClick={(e) => { if (e.target === e.currentTarget) setActiveCourseId(null); }}>
          <div className="ynx-modal ynx-modal-wide">
            <div className="ynx-modal-head">
              <div>
                <div className="ynx-eyebrow">{activeCourse.level} • {activeCourse.topic}</div>
                <h2 className="ynx-modal-title">{activeCourse.title}</h2>
                <div className="ynx-muted-sm">{activeCourse.duration} • {statusLabel(activeCourse.status)}</div>
              </div>
              <button type="button" className="ynx-icon-btn" onClick={() => setActiveCourseId(null)} aria-label="Close"><X size={16} /></button>
            </div>
            <p className="ynx-muted-p" style={{ marginBottom: 14 }}>{activeCourse.summary}</p>
            <div className="ynx-lesson-list">
              {activeCourse.lessons.map((lesson, i) => {
                const checked = !!lessonChecks[i] || activeCourse.status === "done";
                return (
                  <label key={i} className={`ynx-lesson-item ${checked ? "is-done" : ""}`}>
                    <input type="checkbox" checked={checked} onChange={() => toggleLesson(i)} />
                    <span className="ynx-lesson-index">{i + 1}</span>
                    <span className="ynx-lesson-title">{lesson}</span>
                    {checked ? <CheckCircle2 size={16} className="ynx-lesson-check" /> : <BookOpen size={16} className="ynx-lesson-icon" />}
                  </label>
                );
              })}
            </div>
            <div className="ynx-modal-actions">
              <button type="button" className="ynx-btn-ghost" onClick={() => setCourseStatus(activeCourse.id, "in_progress")}>Mark in progress</button>
              <button type="button" className="ynx-btn-light" onClick={() => { setCourseStatus(activeCourse.id, "done"); setActiveCourseId(null); }}>Mark done</button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
