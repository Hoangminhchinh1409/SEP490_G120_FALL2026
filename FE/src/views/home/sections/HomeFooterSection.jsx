"use client";
import React from "react";
import Footer from "@/src/components/common/layout/Footer";

export default function HomeFooterSection({
  onOpenConsultation,
  scrollToSection,
}) {
  return (
    <Footer
      variant="full"
      id="lien-he"
      showCta
      showFloatingButton
      onOpenConsultation={onOpenConsultation}
      onNavigateSection={scrollToSection}
    />
  );
}
