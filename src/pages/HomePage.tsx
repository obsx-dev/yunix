import { useNavigate, Link } from "react-router-dom";
import { useEffect, useState } from "react";
import { initLandingFx } from "@/hooks/useLandingFx";
import { supabase } from "@/integrations/supabase/client";
import { Video, ExternalLink, Play, Youtube, Send, Instagram, Menu } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import TikTokIcon from "@/components/icons/TikTokIcon";
import YunixLogo from "@/components/YunixLogo";
import MobileNavigation from "@/components/MobileNavigation";

// Landing components
// ScrollProgress replaced by #prog (v3 spec)
import ScrollGradientBackground from "@/components/landing/ScrollGradientBackground";
import ParticleField from "@/components/landing/ParticleField";
import HeroSection from "@/components/landing/HeroSection";
import ProblemSection from "@/components/landing/ProblemSection";
import SolutionSection from "@/components/landing/SolutionSection";
import FeatureShowcase from "@/components/landing/FeatureShowcase";
import StatsSection from "@/components/landing/StatsSection";
// Testimonials removed (no fabricated/static quotes)
import CTASection from "@/components/landing/CTASection";
import ScrollReveal from "@/components/landing/ScrollReveal";
import MarketTicker from "@/components/landing/MarketTicker";
import MetricsSection from "@/components/landing/MetricsSection";

interface Course {
  id: string;
  title: string;
  slug: string;
  description: string | null;
  category: string | null;
  thumbnail_url: string | null;
  video_url: string | null;
  published: boolean;
  created_at: string;
}

export default function HomePage() {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [courses, setCourses] = useState<Course[]>([]);
  const [isScrolled, setIsScrolled] = useState(false);
  const [userCount, setUserCount] = useState(60);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);

  useEffect(() => {
    return initLandingFx();
  }, []);

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      if (session) {
        navigate("/app/dashboard");
      }
      setLoading(false);
    });
    fetchCourses();
    fetchUserCount();
    const handleScroll = () => {
      setIsScrolled(window.scrollY > 20);
    };
    window.addEventListener('scroll', handleScroll);
    return () => window.removeEventListener('scroll', handleScroll);
  }, [navigate]);

  const fetchCourses = async () => {
    const { data } = await supabase.from("courses").select("*").eq("published", true).order("created_at", { ascending: false }).limit(3);
    if (data) setCourses(data);
  };

  const fetchUserCount = async () => {
    const { count } = await supabase.from("profiles").select("*", { count: "exact", head: true });
    if (count !== null && count > 0) setUserCount(count);
  };

  // Real-time subscription for user count
  useEffect(() => {
    const subscription = supabase
      .channel('profiles-changes')
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'profiles',
        },
        (payload) => {
          // Optimistic update: increment/decrement based on event
          if (payload.eventType === 'INSERT') {
            setUserCount(prev => prev + 1);
          } else if (payload.eventType === 'DELETE') {
            setUserCount(prev => Math.max(0, prev - 1));
          }
        }
      )
      .subscribe();

    return () => {
      subscription.unsubscribe();
    };
  }, []);

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-transparent">
        <div className="animate-pulse text-muted-foreground">Loading...</div>
      </div>
    );
  }

  return (
    <div className="scroll-snap-container-smooth bg-transparent relative">
      {/* Skip to content link for accessibility */}
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:absolute focus:top-4 focus:left-4 focus:z-[200] focus:px-4 focus:py-2 focus:bg-primary focus:text-primary-foreground focus:rounded-lg focus:outline-none"
      >
        Skip to main content
      </a>

      {/* Scroll-responsive Background Effects */}
      <ScrollGradientBackground />
      <ParticleField particleCount={35} interactive />
      
      {/* Scroll Progress + Ambient Glow (v3 spec) */}
      <div id="prog"></div>
      <div id="glow" aria-hidden="true"></div>

      {/* Morphing Island Navigation (v3 spec) */}
      <header className="ynx-header">
        <nav id="island" aria-label="Main">
          <Link className="ynx-brand" to="/" aria-label="YUNIX home">
            <img src="/yunix logo.png" alt="" onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = 'none'; }} />
            <b>YUNIX</b>
          </Link>
          <div id="dock">
            <i id="pill"></i>
            <a href="#features">Features</a>
            <a href="#stats">Why Yunix</a>
            <Link to="/pricing">Pricing</Link>
            <a href="#cta">Get started</a>
          </div>
          <div className="nav-r">
            <Link className="btn-mag sm ghost hidden sm:inline-flex" to="/auth" data-mag><span>Sign In</span></Link>
            <Link className="btn-mag sm p" to="/auth" data-mag><span>Get Started</span></Link>
            <Button
              variant="ghost"
              size="icon"
              className="md:hidden h-10 w-10 min-h-[44px] min-w-[44px] ml-1"
              onClick={() => setIsMobileMenuOpen(true)}
              aria-label="Open menu"
            >
              <Menu className="h-5 w-5" />
            </Button>
          </div>
        </nav>
      </header>

      {/* Mobile Navigation */}
      <MobileNavigation isOpen={isMobileMenuOpen} onClose={() => setIsMobileMenuOpen(false)} />

      {/* Scroll-based Narrative Sections with Snap */}
      <main id="main-content" className="scroll-snap-section">
        <HeroSection userCount={userCount} />
      </main>
      
      {/* Market Ticker */}
      <MarketTicker />
      
      <section className="scroll-snap-section" aria-labelledby="problem-heading">
        <ProblemSection />
      </section>
      <section className="scroll-snap-section" aria-labelledby="solution-heading">
        <SolutionSection />
      </section>
      <section id="features" aria-labelledby="features-heading">
        <FeatureShowcase />
      </section>

      {/* Metrics Section */}
      <MetricsSection />

      {/* Courses Section */}
      {courses.length > 0 && (
        <section id="courses" className="scroll-snap-section py-20 lg:py-32 px-4 sm:px-6 lg:px-8" aria-labelledby="courses-heading">
          <div className="max-w-7xl mx-auto">
            <ScrollReveal direction="up">
              <div className="text-center mb-16">
                <Badge variant="secondary" className="mb-4">Education</Badge>
                <h2 id="courses-heading" className="text-3xl sm:text-4xl lg:text-5xl font-bold mb-4">Latest Courses</h2>
                <p className="text-lg text-muted-foreground max-w-2xl mx-auto">Start learning with our featured courses designed by expert traders.</p>
              </div>
            </ScrollReveal>
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-6 lg:gap-8" role="list">
              {courses.map((course, index) => (
                <ScrollReveal key={course.id} direction="up" delay={index * 100}>
                  <Card className="glow-card overflow-hidden cursor-pointer group" onClick={() => navigate("/auth")} role="listitem" tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && navigate("/auth")}>
                    <div className="aspect-video bg-muted relative overflow-hidden">
                      {course.thumbnail_url ? (
                        <img src={course.thumbnail_url} alt={`Course thumbnail: ${course.title}`} className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500" loading="lazy" />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center" aria-hidden="true"><Video className="h-12 w-12 text-muted-foreground" /></div>
                      )}
                      <div className="absolute inset-0 bg-gradient-to-t from-black/60 to-transparent opacity-0 group-hover:opacity-100 transition-opacity flex items-end justify-center pb-4">
                        <Button size="sm" variant="secondary" className="gap-2" aria-label={`Start course: ${course.title}`}><Play className="h-4 w-4" />Start Course</Button>
                      </div>
                    </div>
                    <CardHeader className="p-5">
                      <CardTitle className="text-lg line-clamp-1">{course.title}</CardTitle>
                      {course.category && <Badge variant="outline" className="w-fit mt-2">{course.category}</Badge>}
                      <CardDescription className="line-clamp-2 mt-2">{course.description || "No description available"}</CardDescription>
                    </CardHeader>
                  </Card>
                </ScrollReveal>
              ))}
            </div>
            <div className="mt-12 text-center">
              <p className="text-muted-foreground">More courses at <Link to="/courses" className="text-primary hover:underline font-semibold inline-flex items-center gap-1 focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 rounded">YUNIX Education</Link></p>
            </div>
          </div>
        </section>
      )}

      <section id="why" className="scroll-snap-section" aria-labelledby="stats-heading">
        <StatsSection userCount={userCount} />
      </section>
      <section id="cta" className="scroll-snap-section" aria-labelledby="cta-heading">
        <CTASection />
      </section>

                        {/* Footer (yunix footer_2.svg spec) */}
      <footer id="contact" className="ynx-footer">
        {/* Unstretched, proportionally scaled yunix logo.svg watermark */}
        <img
          src="/yunix%20logo.svg"
          alt=""
          aria-hidden="true"
          className="ynx-footer-wm"
          onError={(e) => { const img = e.currentTarget as HTMLImageElement; if (!img.dataset.fallback) { img.dataset.fallback = '1'; img.src = '/yunix logo.png'; } }}
        />

        <div className="ynx-footer-inner">
          <p className="ynx-footer-lead">
            The AI-powered trading journal built for disciplined, funded traders.
          </p>

          <div className="ynx-footer-cols">
            <div className="ynx-footer-col">
              <h4>Products</h4>
              <ul>
                <li><a href="#courses">Education</a></li>
                <li><Link to="/download">Windows App</Link></li>
              </ul>
            </div>

            <div className="ynx-footer-col">
              <h4>Company</h4>
              <ul>
                <li><Link to="/about">About</Link></li>
                <li><Link to="/blog">Blog</Link></li>
                <li><Link to="/careers">Career</Link></li>
                <li><Link to="/contact">Contact</Link></li>
                <li><Link to="/privacy">Privacy Policy</Link></li>
              </ul>
            </div>
          </div>

          <div className="ynx-footer-bottom">
            <span>
              © 2025 YUNIX. All rights reserved. | Developed by{' '}
              <a href="https://official.cloverdigital.com" target="_blank" rel="noopener noreferrer">Clover Digital</a>
            </span>
            <span>v3.0 · Built for traders, by traders</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
