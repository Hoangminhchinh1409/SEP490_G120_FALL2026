"use client";
import React, { useState, useEffect, useMemo, useCallback, useRef } from "react";
import Link from "next/link";
import { API_URL } from "@/src/api/apiConfig";
import BlogDetailView from "./components/BlogDetailView";
import BlogListView from "./components/BlogListView";
import Footer from "@/src/components/common/layout/Footer";

const CATEGORIES = [
    "Tất cả",
    "Thị trường & Vận hành",
    "Công nghệ & AI",
    "Hạ tầng Ga hàng không",
    "Chính sách & Hải quan",
    "Thông báo nội bộ"
];

const getArticleTimestamp = (item) => {
    const raw = item?.publishedAt || item?.createdAt || item?.created_at;
    if (raw) {
        const ts = new Date(raw).getTime();
        if (!Number.isNaN(ts)) return ts;
    }
    return 0;
};

const BlogPage = () => {
    // Danh sách bài viết
    const [articles, setArticles] = useState([]);
    const [listLoading, setListLoading] = useState(true);
    const [listError, setListError] = useState(null);

    // Trạng thái bộ lọc và phân trang
    const [selectedCategory, setSelectedCategory] = useState("Tất cả");
    const [searchQuery, setSearchQuery] = useState("");
    const [sortBy, setSortBy] = useState("newest");
    const [currentPage, setCurrentPage] = useState(1);
    const pageSize = 6; // Quy định 6 bài viết / trang

    // Bài viết được chọn xem chi tiết (nếu null -> hiển thị danh sách)
    const [selectedArticle, setSelectedArticle] = useState(null);
    const [detailLoading, setDetailLoading] = useState(false);
    const [detailError, setDetailError] = useState(null);
    const [copied, setCopied] = useState(false);
    const [copyError, setCopyError] = useState(false);
    const activeRequestRef = useRef(0);
    const [reloadTrigger, setReloadTrigger] = useState(0);

    const handleRetryBlogs = useCallback(() => {
        setListLoading(true);
        setListError(null);
        setReloadTrigger((prev) => prev + 1);
    }, []);

    // Fetch danh sách bài viết đã xuất bản từ backend
    useEffect(() => {
        let mounted = true;
        const loadBlogs = async () => {
            try {
                const res = await fetch(`${API_URL}/blogs`);
                const data = await res.json().catch(() => null);
                if (!res.ok || !data?.success || !Array.isArray(data.blogs)) {
                    throw new Error(data?.message || "Không thể tải danh sách tin tức.");
                }
                if (mounted) {
                    setArticles(data.blogs);
                    setListError(null);
                }
            } catch (error) {
                console.error("Lỗi khi tải danh sách tin tức từ server:", error);
                if (mounted) {
                    setListError(error?.message || "Không thể kết nối máy chủ để tải danh sách tin tức.");
                }
            } finally {
                if (mounted) setListLoading(false);
            }
        };

        loadBlogs();
        return () => {
            mounted = false;
        };
    }, [reloadTrigger]);

    // Tải chi tiết bài viết từ API (tăng 1 lượt xem và lấy bài viết liên quan)
    const loadArticleById = useCallback(async (id, fallbackArticle = null) => {
        const normalizedId = String(id ?? "").trim();
        if (!/^[1-9]\d*$/.test(normalizedId)) {
            activeRequestRef.current += 1;
            setSelectedArticle(null);
            setDetailError("Bài viết không tồn tại hoặc đã bị gỡ");
            setDetailLoading(false);
            return;
        }

        const requestToken = ++activeRequestRef.current;
        setDetailError(null);
        if (fallbackArticle) {
            setSelectedArticle(fallbackArticle);
            setDetailLoading(false);
        } else {
            setSelectedArticle(null);
            setDetailLoading(true);
        }

        try {
            const res = await fetch(`${API_URL}/blogs/${normalizedId}`);
            let data = null;
            try {
                data = await res.json();
            } catch {
                data = null;
            }

            if (requestToken !== activeRequestRef.current) return;

            if (res.status === 404 || !res.ok || !data?.success || !data?.blog) {
                setSelectedArticle(null);
                setDetailError(
                    res.status === 404
                        ? "Bài viết không tồn tại hoặc đã bị gỡ"
                        : (data?.message || "Không thể tải bài viết. Vui lòng thử lại sau.")
                );
                return;
            }

            setSelectedArticle({
                ...data.blog,
                relatedBlogs: Array.isArray(data.related) ? data.related : []
            });
            setArticles((prev) =>
                prev.map((a) =>
                    String(a.id) === String(data.blog.id)
                        ? { ...a, views: data.blog.views }
                        : a
                )
            );
        } catch (err) {
            if (requestToken !== activeRequestRef.current) return;
            console.error("Lỗi lấy chi tiết bài viết từ API:", err);
            if (!fallbackArticle) {
                setSelectedArticle(null);
                setDetailError("Không thể kết nối máy chủ để tải bài viết.");
            }
        } finally {
            if (requestToken === activeRequestRef.current) {
                setDetailLoading(false);
            }
        }
    }, []);

    // Đồng bộ URL parameter (?id=...) khi mở trang hoặc nhấn back/forward
    useEffect(() => {
        const handleUrlSync = () => {
            if (typeof window === "undefined") return;
            const params = new URLSearchParams(window.location.search);
            const id = params.get("id");

            if (id !== null && id !== "") {
                loadArticleById(id);
            } else if (params.has("id")) {
                loadArticleById("");
            } else {
                activeRequestRef.current += 1;
                setSelectedArticle(null);
                setDetailError(null);
                setDetailLoading(false);
            }
        };

        handleUrlSync();
        window.addEventListener("popstate", handleUrlSync);
        return () => window.removeEventListener("popstate", handleUrlSync);
    }, [loadArticleById]);

    // Lọc và sắp xếp bài viết
    const filteredArticles = useMemo(() => {
        const q = searchQuery.trim().toLowerCase();
        return articles
            .filter((item) => {
                const matchCategory =
                    selectedCategory === "Tất cả" ||
                    item.category === selectedCategory ||
                    (selectedCategory === "Công nghệ & AI" && item.category === "Công nghệ & AI Chuỗi cung ứng");
                const matchSearch =
                    q === "" ||
                    item.title?.toLowerCase().includes(q) ||
                    item.summary?.toLowerCase().includes(q) ||
                    item.content?.toLowerCase().includes(q);
                return matchCategory && matchSearch;
            })
            .sort((a, b) => {
                if (sortBy === "views") return (Number(b.views) || 0) - (Number(a.views) || 0);
                if (sortBy === "title") return (a.title || "").localeCompare(b.title || "", "vi");
                const diff = getArticleTimestamp(b) - getArticleTimestamp(a);
                if (diff !== 0) return diff;
                return (Number(b.id) || 0) - (Number(a.id) || 0);
            });
    }, [articles, selectedCategory, searchQuery, sortBy]);

    // Tính toán phân trang
    const totalPages = Math.max(1, Math.ceil(filteredArticles.length / pageSize));
    const activePage = Math.min(currentPage, totalPages);
    const paginatedArticles = useMemo(() => {
        const startIndex = (activePage - 1) * pageSize;
        return filteredArticles.slice(startIndex, startIndex + pageSize);
    }, [filteredArticles, activePage, pageSize]);

    // Xử lý chuyển bài viết & cập nhật URL
    const handleSelectArticle = (article) => {
        if (!article?.id) return;
        if (typeof window !== "undefined") {
            window.history.pushState({}, "", `/blog?id=${article.id}`);
            window.scrollTo({ top: 0, behavior: "smooth" });
        }
        loadArticleById(article.id, article);
    };

    const handleBackToList = () => {
        activeRequestRef.current += 1;
        setSelectedArticle(null);
        setDetailError(null);
        setDetailLoading(false);
        if (typeof window !== "undefined") {
            window.history.pushState({}, "", `/blog`);
            window.scrollTo({ top: 0, behavior: "smooth" });
        }
    };

    const handleSelectCategoryFromDetail = (category) => {
        setSelectedCategory(category || "Tất cả");
        setCurrentPage(1);
        handleBackToList();
    };

    const handleCopyLink = async () => {
        if (typeof window === "undefined") return;
        const url = window.location.href;
        let copiedOk = false;

        try {
            if (navigator?.clipboard && typeof navigator.clipboard.writeText === "function") {
                await navigator.clipboard.writeText(url);
                copiedOk = true;
            }
        } catch {
            copiedOk = false;
        }

        if (!copiedOk && typeof document !== "undefined") {
            try {
                const textarea = document.createElement("textarea");
                textarea.value = url;
                textarea.setAttribute("readonly", "");
                textarea.style.position = "fixed";
                textarea.style.left = "-9999px";
                textarea.style.opacity = "0";
                document.body.appendChild(textarea);
                textarea.focus();
                textarea.select();
                copiedOk = Boolean(document.execCommand && document.execCommand("copy"));
                document.body.removeChild(textarea);
            } catch {
                copiedOk = false;
            }
        }

        if (copiedOk) {
            setCopied(true);
            setCopyError(false);
            setTimeout(() => setCopied(false), 2500);
        } else {
            setCopied(false);
            setCopyError(true);
            setTimeout(() => setCopyError(false), 3000);
        }
    };

    const handlePageChange = (newPage) => {
        if (newPage >= 1 && newPage <= totalPages) {
            setCurrentPage(newPage);
            const gridEl = document.getElementById("articles-grid-top");
            if (gridEl) {
                gridEl.scrollIntoView({ behavior: "smooth" });
            } else {
                window.scrollTo({ top: 380, behavior: "smooth" });
            }
        }
    };

    // Bài viết tiêu điểm (ưu tiên bài có is_featured === true, mới nhất)
    const featuredArticle = useMemo(() => {
        return articles.find((a) => a.is_featured) || articles[0] || null;
    }, [articles]);

    // 4 bài đọc nhiều nhất cho widget sidebar
    const trendingArticles = useMemo(() => {
        return [...articles].sort((a, b) => (Number(b.views) || 0) - (Number(a.views) || 0)).slice(0, 4);
    }, [articles]);

    return (
        <div className="bg-surface font-body-md text-body-md text-on-surface antialiased min-h-screen flex flex-col justify-between">
            {/* Header chung */}
            <header className="fixed top-0 w-full z-50 bg-surface-container-lowest/90 backdrop-blur-xl shadow-[0_1px_8px_rgba(15,43,92,0.06)] border-b border-surface-container/60">
                <div className="h-20 w-full px-margin-lg flex items-center justify-between">
                    <div className="flex items-center gap-space-lg">
                        <Link className="flex items-center gap-space-xs group" data-path="trang-chu" href="/">
                            <span className="font-headline-lg text-headline-lg text-primary tracking-tight">
                                NEX<span className="text-on-tertiary-container">LOG</span>
                            </span>
                            <span className="hidden xl:inline-block px-space-xs py-0.5 rounded bg-surface-container-low text-secondary font-label-sm text-label-sm uppercase tracking-wider">
                                AeroCargo
                            </span>
                        </Link>
                        <nav className="hidden lg:flex items-center gap-space-lg ml-space-md">
                            <Link className="font-label-lg text-label-lg text-on-surface-variant hover:text-on-surface transition-colors" href="/#gioi-thieu">
                                Về NEXLOG
                            </Link>
                            <Link className="font-label-lg text-label-lg text-on-surface-variant hover:text-on-surface transition-colors" href="/#tinh-nang">
                                Dịch vụ
                            </Link>
                            <Link className="font-label-lg text-label-lg text-on-surface-variant hover:text-on-surface transition-colors" href="/#he-thong">
                                Khách hàng &amp; Đối tác
                            </Link>
                            <Link className="font-label-lg text-label-lg text-secondary font-bold" href="/blog">
                                Tin tức &amp; Sự kiện
                            </Link>
                            <Link className="font-label-lg text-label-lg text-on-surface-variant hover:text-on-surface transition-colors" href="/#faq">
                                Hỏi đáp
                            </Link>
                        </nav>
                    </div>

                    <div className="flex items-center gap-space-sm">
                        {/* Đã gỡ nút Đăng nhập hệ thống trên trang tin tức công khai cho khách hàng */}
                    </div>
                </div>
            </header>

            {/* Nội dung trang: Chi tiết, Thông báo không tìm thấy, hoặc Danh sách */}
            <main className="flex-1 pt-20">
                {detailLoading ? (
                    <div className="w-full px-margin-lg py-space-xl">
                        <div className="max-w-3xl mx-auto bg-surface-container-lowest p-space-xl rounded-2xl shadow-sm border border-surface-container-low text-center flex flex-col items-center gap-space-sm">
                            <span className="material-symbols-outlined text-4xl text-secondary animate-spin">progress_activity</span>
                            <p className="font-headline-sm text-primary">Đang tải nội dung bài viết...</p>
                        </div>
                    </div>
                ) : detailError ? (
                    <div className="w-full px-margin-lg py-space-xl">
                        <div className="max-w-2xl mx-auto bg-surface-container-lowest p-space-xl rounded-2xl shadow-sm border border-surface-container-low text-center flex flex-col items-center gap-space-md">
                            <div className="w-16 h-16 rounded-full bg-surface-container-low flex items-center justify-center text-secondary">
                                <span className="material-symbols-outlined text-4xl">article</span>
                            </div>
                            <h1 className="font-headline-lg text-2xl text-primary font-bold">
                                {detailError}
                            </h1>
                            <p className="font-body-md text-on-surface-variant max-w-md">
                                Liên kết bài viết bạn truy cập không hợp lệ, không tồn tại hoặc bài viết đã bị gỡ khỏi hệ thống.
                            </p>
                            <button
                                onClick={handleBackToList}
                                type="button"
                                className="inline-flex items-center gap-2 px-space-lg py-2.5 rounded-xl bg-primary text-on-primary hover:bg-primary-container font-label-lg transition-colors cursor-pointer shadow-sm"
                            >
                                <span className="material-symbols-outlined text-base">arrow_back</span>
                                Quay lại danh sách tin tức
                            </button>
                        </div>
                    </div>
                ) : selectedArticle ? (
                    <BlogDetailView
                        selectedArticle={selectedArticle}
                        handleBackToList={handleBackToList}
                        handleSelectArticle={handleSelectArticle}
                        handleCopyLink={handleCopyLink}
                        copied={copied}
                        copyError={copyError}
                        trendingArticles={trendingArticles}
                        onSelectCategory={handleSelectCategoryFromDetail}
                    />
                ) : listError && !listLoading ? (
                    <div className="w-full px-margin-lg py-space-xl">
                        <div className="max-w-2xl mx-auto bg-surface-container-lowest p-space-xl rounded-2xl shadow-sm border border-red-200 text-center flex flex-col items-center gap-space-md">
                            <div className="w-16 h-16 rounded-full bg-red-50 flex items-center justify-center text-red-600">
                                <span className="material-symbols-outlined text-4xl">error_outline</span>
                            </div>
                            <h2 className="font-headline-lg text-xl text-primary font-bold">
                                Không thể tải danh sách tin tức
                            </h2>
                            <p className="font-body-md text-on-surface-variant max-w-md">
                                {listError}
                            </p>
                            <button
                                onClick={handleRetryBlogs}
                                type="button"
                                className="inline-flex items-center gap-2 px-space-lg py-2.5 rounded-xl bg-primary text-on-primary hover:bg-primary-container font-label-lg transition-colors cursor-pointer shadow-sm"
                            >
                                <span className="material-symbols-outlined text-base">refresh</span>
                                Thử lại
                            </button>
                        </div>
                    </div>
                ) : (
                    <BlogListView
                        CATEGORIES={CATEGORIES}
                        selectedCategory={selectedCategory}
                        setSelectedCategory={setSelectedCategory}
                        searchQuery={searchQuery}
                        setSearchQuery={setSearchQuery}
                        sortBy={sortBy}
                        setSortBy={setSortBy}
                        setCurrentPage={setCurrentPage}
                        featuredArticle={featuredArticle}
                        filteredArticles={filteredArticles}
                        paginatedArticles={paginatedArticles}
                        activePage={activePage}
                        totalPages={totalPages}
                        pageSize={pageSize}
                        handlePageChange={handlePageChange}
                        handleSelectArticle={handleSelectArticle}
                        trendingArticles={trendingArticles}
                        listLoading={listLoading}
                    />
                )}
            </main>

            {/* Footer chung */}
            <Footer variant="full" showCta showFloatingButton />
        </div>
    );
};

export default BlogPage;
