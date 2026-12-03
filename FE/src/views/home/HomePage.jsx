"use client";
import React, { useState, useEffect, useCallback, useRef } from "react";
import { API_URL } from "@/src/api/apiConfig";
import ConsultationBookingModal from "@/src/components/home/ConsultationBookingModal";
import {
  SECTION_IDS,
  easeInOutCubic,
  getArticleTimestamp,
} from "./sections/homePageData";
import HomeHeaderSection from "./sections/HomeHeaderSection";
import HomeHeroSection from "./sections/HomeHeroSection";
import HomeServicesSection from "./sections/HomeServicesSection";
import HomePortalsFaqNewsSection from "./sections/HomePortalsFaqNewsSection";
import HomeFooterSection from "./sections/HomeFooterSection";

export default function HomePage() {
  const [isConsultationOpen, setIsConsultationOpen] = useState(false);
  const [blogs, setBlogs] = useState([]);
  const [blogsLoading, setBlogsLoading] = useState(true);

  const [activeSection, setActiveSection] = useState("");
  const scrollRafRef = useRef(null);

  const cancelScrollAnimation = useCallback(() => {
    if (scrollRafRef.current !== null) {
      cancelAnimationFrame(scrollRafRef.current);
      scrollRafRef.current = null;
    }
  }, []);

  const scrollToSection = useCallback(
    (e, sectionId) => {
      if (e) e.preventDefault();
      cancelScrollAnimation();

      let targetY = 0;
      if (sectionId) {
        const el = document.getElementById(sectionId);
        if (!el) return;
        const headerOffset = 80;
        targetY = Math.max(
          0,
          el.getBoundingClientRect().top + window.scrollY - headerOffset,
        );
      }

      window.history.replaceState(
        null,
        "",
        sectionId ? `#${sectionId}` : window.location.pathname,
      );
      setActiveSection(sectionId || "");

      const prefersReducedMotion = window.matchMedia(
        "(prefers-reduced-motion: reduce)",
      ).matches;
      if (prefersReducedMotion) {
        window.scrollTo(0, targetY);
        return;
      }

      const startY = window.scrollY;
      const distance = targetY - startY;
      if (Math.abs(distance) < 2) {
        window.scrollTo(0, targetY);
        return;
      }

      const duration = 650;
      let startTime = null;

      const step = (timestamp) => {
        if (startTime === null) startTime = timestamp;
        const elapsed = timestamp - startTime;
        const progress = Math.min(elapsed / duration, 1);
        const eased = easeInOutCubic(progress);
        window.scrollTo(0, startY + distance * eased);

        if (progress < 1) {
          scrollRafRef.current = requestAnimationFrame(step);
        } else {
          scrollRafRef.current = null;
        }
      };

      scrollRafRef.current = requestAnimationFrame(step);
    },
    [cancelScrollAnimation],
  );

  useEffect(() => {
    let ticking = false;
    const updateActiveSection = () => {
      ticking = false;
      if (window.scrollY < 160) {
        setActiveSection("");
        return;
      }
      if (
        window.innerHeight + window.scrollY >=
        document.documentElement.scrollHeight - 24
      ) {
        setActiveSection("lien-he");
        return;
      }
      for (let i = SECTION_IDS.length - 1; i >= 0; i -= 1) {
        const id = SECTION_IDS[i];
        const el = document.getElementById(id);
        if (el && el.getBoundingClientRect().top <= 130) {
          setActiveSection(id);
          return;
        }
      }
    };

    const onScroll = () => {
      if (!ticking) {
        ticking = true;
        requestAnimationFrame(updateActiveSection);
      }
    };

    const onUserInterrupt = () => {
      cancelScrollAnimation();
    };

    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("wheel", onUserInterrupt, { passive: true });
    window.addEventListener("touchstart", onUserInterrupt, { passive: true });

    return () => {
      cancelScrollAnimation();
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("wheel", onUserInterrupt);
      window.removeEventListener("touchstart", onUserInterrupt);
    };
  }, [cancelScrollAnimation]);

  useEffect(() => {
    let mounted = true;
    const fetchLatestBlogs = async () => {
      try {
        const res = await fetch(`${API_URL}/blogs`);
        if (!res.ok) return;
        const data = await res.json();
        if (mounted && data?.success && Array.isArray(data.blogs)) {
          const sorted = [...data.blogs]
            .sort((a, b) => getArticleTimestamp(b) - getArticleTimestamp(a))
            .slice(0, 3);
          setBlogs(sorted);
        }
      } catch {
        // Bỏ qua khi backend chưa sẵn sàng để trang chủ vẫn hiển thị bình thường
      } finally {
        if (mounted) setBlogsLoading(false);
      }
    };

    fetchLatestBlogs();
    return () => {
      mounted = false;
    };
  }, []);

  const handleOpenConsultation = useCallback(() => {
    setIsConsultationOpen(true);
  }, []);

  return (
    <>
      <HomeHeaderSection
        activeSection={activeSection}
        scrollToSection={scrollToSection}
        onOpenConsultation={handleOpenConsultation}
      />

      <main className="w-full pt-20 bg-surface min-h-screen">
        <div className="flex flex-col w-full">
          <HomeHeroSection
            onOpenConsultation={handleOpenConsultation}
            scrollToSection={scrollToSection}
          />

          <HomeServicesSection />

          <HomePortalsFaqNewsSection
            blogs={blogs}
            blogsLoading={blogsLoading}
          />
        </div>
      </main>

      <HomeFooterSection
        onOpenConsultation={handleOpenConsultation}
        scrollToSection={scrollToSection}
      />

      {isConsultationOpen && (
        <ConsultationBookingModal
          open={isConsultationOpen}
          onCancel={() => setIsConsultationOpen(false)}
        />
      )}
    </>
  );
}
