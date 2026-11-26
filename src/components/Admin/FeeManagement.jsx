import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import axios from "axios";
import { Toaster, toast } from "react-hot-toast";
import { useNavigate, useParams } from "react-router-dom";
import Sidebar from "../Sidebar";
import Footer from "../footer";
import logo from "./../../images/logo.png";
import "./FeeManagement.css";
import { useAppContext } from "../../contextApi/AppContext";

/* ---------- helpers ---------- */

const getAuthHeaders = () => {
  const token = localStorage.getItem("token");
  return token ? { Authorization: `Bearer ${token}` } : {};
};

const getCurrentMonth = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
};

const formatMonthLabel = (key) => {
  const [y, m] = key.split("-").map(Number);
  return new Date(y, m - 1, 1).toLocaleString("default", {
    month: "long",
    year: "numeric",
  });
};

const formatPKR = (value) => `PKR ${Number(value || 0).toLocaleString()}`;

// 180300 -> "One lakh eighty thousand three hundred" (South Asian grouping)
const ONES = [
  "", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine",
  "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen",
  "seventeen", "eighteen", "nineteen",
];
const TENS = [
  "", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty",
  "ninety",
];

const belowThousand = (n) => {
  const words = [];
  const hundreds = Math.floor(n / 100);
  const rest = n % 100;
  if (hundreds) words.push(`${ONES[hundreds]} hundred`);
  if (rest) {
    words.push(
      rest < 20
        ? ONES[rest]
        : TENS[Math.floor(rest / 10)] + (rest % 10 ? `-${ONES[rest % 10]}` : ""),
    );
  }
  return words.join(" ");
};

const amountInWords = (value) => {
  let n = Math.round(Number(value) || 0);
  if (n === 0) return "Zero";

  const sign = n < 0 ? "minus " : "";
  n = Math.abs(n);

  const units = [
    [1e9, "arab"],
    [1e7, "crore"],
    [1e5, "lakh"],
    [1e3, "thousand"],
  ];
  const parts = [];
  for (const [size, label] of units) {
    const count = Math.floor(n / size);
    if (count) {
      parts.push(`${belowThousand(count)} ${label}`);
      n %= size;
    }
  }
  if (n) parts.push(belowThousand(n));

  const text = sign + parts.join(" ");
  return text.charAt(0).toUpperCase() + text.slice(1);
};

const STATUS_LABELS = {
  paid: "Paid",
  partial: "Partial",
  unpaid: "Unpaid",
  none: "Not generated",
};

const STATUS_FILTERS = [
  { key: "all", label: "All" },
  { key: "paid", label: "Paid" },
  { key: "partial", label: "Partial" },
  { key: "unpaid", label: "Unpaid" },
];

function FeeManagement() {
  const navigate = useNavigate();
  const { studentId } = useParams();
  const { classOptions, API_BASE_URL } = useAppContext();

  const [month, setMonth] = useState(getCurrentMonth());
  const [viewMode, setViewMode] = useState("month"); // "month" | "all"
  const isAllTime = viewMode === "all";
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(false);

  const [activeCard, setActiveCard] = useState(null);
  const [selectedClass, setSelectedClass] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [searchText, setSearchText] = useState("");

  const [payRow, setPayRow] = useState(null);
  const [payAmount, setPayAmount] = useState("");
  const [isSaving, setIsSaving] = useState(false);

  const prefilledFromRoute = useRef(false);

  /* ---------- data ---------- */

  const fetchOverview = useCallback(async () => {
    setLoading(true);
    try {
      const res = await axios.get(`${API_BASE_URL}/students/getFeeOverview`, {
        params: { month: isAllTime ? "all" : month },
        headers: getAuthHeaders(),
      });
      if (res.data?.success) {
        setRows(res.data.rows || []);
      } else {
        toast.error(res.data?.message || "Failed to load fee overview");
      }
    } catch (error) {
      setRows([]);
      toast.error(
        error?.response?.data?.message || "Failed to load fee overview",
      );
    } finally {
      setLoading(false);
    }
  }, [API_BASE_URL, month, isAllTime]);

  useEffect(() => {
    fetchOverview();
  }, [fetchOverview]);

  // Keeps the old "/fee-management/:studentId" links (Fees button on the
  // Student Manage page) working: opens the list with that student searched.
  useEffect(() => {
    if (
      !studentId ||
      studentId === ":studentId" ||
      prefilledFromRoute.current ||
      rows.length === 0
    ) {
      return;
    }
    const match = rows.find((r) => String(r.studentId) === String(studentId));
    if (match) {
      setSearchText(match.rollNumber || match.name);
      setActiveCard("total");
    }
    prefilledFromRoute.current = true;
  }, [studentId, rows]);

  /* ---------- totals ---------- */

  const totals = useMemo(() => {
    const t = {
      totalFee: 0,
      totalPaid: 0,
      totalRemaining: 0,
      totalArrears: 0,
      feeCount: 0,
      paidCount: 0,
      remainingCount: 0,
      arrearsCount: 0,
    };
    rows.forEach((r) => {
      if (r.hasFee) {
        t.totalFee += r.finalFee;
        t.totalPaid += r.amountPaid;
        t.totalRemaining += r.remainingFee;
        t.feeCount += 1;
        if (r.amountPaid > 0) t.paidCount += 1;
        if (r.remainingFee > 0) t.remainingCount += 1;
      }
      if (r.arrears > 0) {
        t.totalArrears += r.arrears;
        t.arrearsCount += 1;
      }
    });
    return t;
  }, [rows]);

  const collectedPct =
    totals.totalFee > 0
      ? Math.round((totals.totalPaid / totals.totalFee) * 100)
      : 0;

  const allCards = [
    {
      key: "total",
      title: isAllTime ? "Total Billed" : "Total To Be Paid",
      value: totals.totalFee,
      count: totals.feeCount,
      icon: "fa-file-invoice-dollar",
      tone: "blue",
    },
    {
      key: "paid",
      title: isAllTime ? "Total Collected" : "Total Paid",
      value: totals.totalPaid,
      count: totals.paidCount,
      icon: "fa-circle-check",
      tone: "green",
      hint: isAllTime ? `${collectedPct}% of billed` : undefined,
    },
    {
      key: "remaining",
      title: isAllTime ? "Total Pending" : "Total Remaining",
      value: totals.totalRemaining,
      count: totals.remainingCount,
      icon: "fa-hourglass-half",
      tone: "amber",
    },
    {
      key: "arrears",
      title: "Total Arrears",
      value: totals.totalArrears,
      count: totals.arrearsCount,
      icon: "fa-triangle-exclamation",
      tone: "red",
      hint: "Pending from earlier months",
    },
  ];

  // In all-time mode every pending amount is already in "Total Pending",
  // so the separate arrears card would only repeat it.
  const cards = isAllTime
    ? allCards.filter((c) => c.key !== "arrears")
    : allCards;

  /* ---------- filtering ---------- */

  const filteredRows = useMemo(() => {
    let list = rows;

    switch (activeCard) {
      case "total":
        list = list.filter((r) => r.hasFee);
        break;
      case "paid":
        list = list.filter((r) => r.amountPaid > 0);
        break;
      case "remaining":
        list = list.filter((r) => r.remainingFee > 0);
        break;
      case "arrears":
        list = list.filter((r) => r.arrears > 0);
        break;
      default:
        break;
    }

    if (selectedClass !== "all") {
      list = list.filter((r) => String(r.classInfo) === String(selectedClass));
    }

    if (statusFilter !== "all") {
      list = list.filter((r) => r.status === statusFilter);
    }

    if (searchText.trim()) {
      const q = searchText.trim().toLowerCase();
      list = list.filter(
        (r) =>
          r.name?.toLowerCase().includes(q) ||
          r.rollNumber?.toString().toLowerCase().includes(q) ||
          r.fatherName?.toLowerCase().includes(q) ||
          r.fatherContact?.includes(searchText.trim()),
      );
    }

    return list;
  }, [rows, activeCard, selectedClass, statusFilter, searchText]);

  const handleCardClick = (key) => {
    setActiveCard((prev) => (prev === key ? null : key));
    setStatusFilter("all");
  };

  const activeCardTitle = cards.find((c) => c.key === activeCard)?.title;

  /* ---------- actions ---------- */

  const switchViewMode = (mode) => {
    setViewMode(mode);
    setStatusFilter("all");
    if (mode === "all" && activeCard === "arrears") setActiveCard(null);
  };

  // All-time rows are totals across months, so payments are made inside a
  // single month. This jumps to the student's oldest month with a balance.
  const collectFromRow = (row) => {
    if (!row.oldestUnpaidMonth) {
      toast.success("Nothing pending for this student");
      return;
    }
    setViewMode("month");
    setMonth(row.oldestUnpaidMonth);
    setSelectedClass("all");
    setStatusFilter("all");
    setSearchText(row.rollNumber || row.name);
    setActiveCard("remaining");
  };

  const openVoucher = (row) => {
    if (!row.fee) {
      toast.error("No fee has been generated for this month");
      return;
    }
    localStorage.setItem("voucherStudent", JSON.stringify(row.student));
    localStorage.setItem("voucherStudentId", row.studentId);
    localStorage.setItem("feeHistory", JSON.stringify([row.fee]));
    navigate(
      `/student/fee-voucher?studentId=${row.studentId}&month=${row.fee.month}`,
    );
  };

  const openPayModal = (row) => {
    if (!row.feeId) {
      toast.error(
        "No fee has been generated for this month. Pick the month the arrears belong to.",
      );
      return;
    }
    setPayRow(row);
    setPayAmount(String(row.amountPaid || 0));
  };

  const closePayModal = () => {
    if (isSaving) return;
    setPayRow(null);
    setPayAmount("");
  };

  const handleSavePayment = async (e) => {
    e.preventDefault();
    if (!payRow) return;

    const amount = Number(payAmount);
    if (payAmount === "" || Number.isNaN(amount) || amount < 0) {
      toast.error("Enter a valid amount");
      return;
    }
    if (amount > payRow.finalFee) {
      toast.error(`Amount cannot exceed ${formatPKR(payRow.finalFee)}`);
      return;
    }

    setIsSaving(true);
    try {
      const res = await axios.put(
        `${API_BASE_URL}/students/payStudentFee/${payRow.feeId}`,
        { amountPaid: amount },
        { headers: getAuthHeaders() },
      );
      if (!res.data?.success) {
        throw new Error(res.data?.message || "Failed to save payment");
      }
      toast.success("Payment saved");
      setPayRow(null);
      setPayAmount("");
      fetchOverview();
    } catch (error) {
      toast.error(
        error?.response?.data?.message ||
          error.message ||
          "Failed to save payment",
      );
    } finally {
      setIsSaving(false);
    }
  };

  const payAmountNumber = Number(payAmount) || 0;
  const payRemaining = payRow ? Math.max(payRow.finalFee - payAmountNumber, 0) : 0;

  /* ---------- render ---------- */

  return (
    <Sidebar>
      <Toaster position="top-right" />

      <div className="fm-content-wrapper">
        <section className="fm-header-card">
          <div className="fm-logo-wrap">
            <img src={logo} alt="EC Portal" className="fm-logo" />
          </div>
          <h2 className="fm-heading mb-0">EC Fee Management</h2>
        </section>

        {/* Month filter */}
        <section className="fm-month-bar mt-4">
          <span className="fm-month-label">View</span>
          <div className="fm-pill-group">
            <button
              type="button"
              className={`fm-pill ${isAllTime ? "active" : ""}`}
              onClick={() => switchViewMode("all")}
            >
              All time
            </button>
            <button
              type="button"
              className={`fm-pill ${!isAllTime ? "active" : ""}`}
              onClick={() => switchViewMode("month")}
            >
              By month
            </button>
          </div>
          {isAllTime ? (
            <span className="fm-month-text">
              Everything billed and collected since the start
            </span>
          ) : (
            <>
              <input
                id="fm-month"
                type="month"
                aria-label="Fee month"
                className="form-control fm-month-input"
                value={month}
                max={getCurrentMonth()}
                onChange={(e) => e.target.value && setMonth(e.target.value)}
              />
              <span className="fm-month-text">{formatMonthLabel(month)}</span>
            </>
          )}
        </section>

        {/* Summary cards */}
        <section className="fm-card-section mt-3 mb-4">
          <div className="fm-card-grid">
            {cards.map((card) => (
              <div
                key={card.key}
                className={`fm-summary-box fm-tone-${card.tone} ${
                  activeCard === card.key ? "active" : ""
                }`}
                onClick={() => handleCardClick(card.key)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    handleCardClick(card.key);
                  }
                }}
              >
                <div className="fm-summary-top">
                  <span className="fm-summary-title">{card.title}</span>
                  <i className={`fas ${card.icon} fm-summary-icon`}></i>
                </div>
                <div className="fm-summary-value">
                  {loading ? "..." : formatPKR(card.value)}
                </div>
                <div className="fm-summary-words">
                  {loading ? "" : amountInWords(card.value)}
                </div>
                <div className="fm-summary-sub">
                  {loading
                    ? "Loading"
                    : `${card.count} student${card.count === 1 ? "" : "s"}`}
                  {card.hint ? ` · ${card.hint}` : ""}
                </div>
              </div>
            ))}
          </div>
        </section>

        {activeCard && (
          <>
            <div className="fm-section-title mb-2">
              {activeCardTitle} &mdash;{" "}
              {isAllTime ? "All time" : formatMonthLabel(month)}
            </div>

            {/* Filters */}
            <section className="fm-filter-card mb-3">
              <div className="fm-search-wrap">
                <i className="fas fa-search fm-search-icon"></i>
                <input
                  type="text"
                  className="form-control fm-search-input"
                  placeholder="Search by name, roll number, father name or contact..."
                  value={searchText}
                  onChange={(e) => setSearchText(e.target.value)}
                />
              </div>

              <div className="fm-filter-row">
                <span className="fm-filter-label">Class</span>
                <div className="fm-pill-group">
                  <button
                    type="button"
                    className={`fm-pill ${selectedClass === "all" ? "active" : ""}`}
                    onClick={() => setSelectedClass("all")}
                  >
                    All classes
                  </button>
                  {(classOptions || []).map((option) => (
                    <button
                      key={option._id}
                      type="button"
                      className={`fm-pill ${
                        String(selectedClass) === String(option._id)
                          ? "active"
                          : ""
                      }`}
                      onClick={() => setSelectedClass(option._id)}
                    >
                      {option.name}
                    </button>
                  ))}
                </div>
              </div>

              <div className="fm-filter-row">
                <span className="fm-filter-label">Status</span>
                <div className="fm-pill-group">
                  {STATUS_FILTERS.map((s) => (
                    <button
                      key={s.key}
                      type="button"
                      className={`fm-pill ${statusFilter === s.key ? "active" : ""}`}
                      onClick={() => setStatusFilter(s.key)}
                    >
                      {s.label}
                    </button>
                  ))}
                </div>
              </div>
            </section>

            {/* Students table */}
            <section className="fm-table-card">
              <div className="table-responsive">
                <table className="table table-hover align-middle mb-0">
                  <thead className="fm-table-head">
                    <tr>
                      <th>#</th>
                      <th>Name</th>
                      <th>Roll No.</th>
                      <th>Father Contact</th>
                      <th>Total Fee</th>
                      <th>Paid</th>
                      <th>Remaining</th>
                      {isAllTime ? <th>Months</th> : <th>Arrears</th>}
                      <th>Status</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {loading ? (
                      <tr>
                        <td colSpan="10" className="text-center py-4">
                          Loading fee records...
                        </td>
                      </tr>
                    ) : filteredRows.length === 0 ? (
                      <tr>
                        <td colSpan="10" className="text-center py-4">
                          No students match these filters.
                        </td>
                      </tr>
                    ) : (
                      filteredRows.map((row, index) => (
                        <tr key={row.registrationId || row.studentId}>
                          <td>{index + 1}</td>
                          <td>
                            {row.name}
                            {!row.isActive && (
                              <span className="badge bg-secondary ms-2">
                                Inactive
                              </span>
                            )}
                          </td>
                          <td>{row.rollNumber}</td>
                          <td>
                            {row.fatherContact ? (
                              <a
                                href={`https://wa.me/${row.fatherContact.replace(/\D/g, "")}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="fm-whatsapp-link"
                                title="Open WhatsApp chat"
                              >
                                <i className="fab fa-whatsapp"></i>
                                {row.fatherContact}
                              </a>
                            ) : (
                              <span className="text-muted">N/A</span>
                            )}
                          </td>
                          <td>{row.hasFee ? formatPKR(row.finalFee) : "-"}</td>
                          <td>{row.hasFee ? formatPKR(row.amountPaid) : "-"}</td>
                          <td>
                            {row.hasFee ? formatPKR(row.remainingFee) : "-"}
                          </td>
                          {isAllTime ? (
                            <td>{row.monthsCount || "-"}</td>
                          ) : (
                            <td
                              className={
                                row.arrears > 0 ? "fm-arrears-text" : ""
                              }
                            >
                              {row.arrears > 0 ? formatPKR(row.arrears) : "-"}
                            </td>
                          )}
                          <td>
                            <span
                              className={`fm-status-badge fm-status-${row.status}`}
                            >
                              {STATUS_LABELS[row.status] || row.status}
                            </span>
                          </td>
                          <td>
                            <div className="fm-manage-actions">
                              {isAllTime ? (
                                <button
                                  type="button"
                                  className="btn btn-sm btn-dark"
                                  onClick={() => collectFromRow(row)}
                                  disabled={!row.oldestUnpaidMonth}
                                  title="Open the oldest month with a pending balance"
                                >
                                  <i className="fas fa-money-bill me-1"></i>
                                  Collect
                                </button>
                              ) : (
                                <>
                                  <button
                                    type="button"
                                    className="btn btn-sm btn-dark"
                                    onClick={() => openPayModal(row)}
                                  >
                                    <i className="fas fa-money-bill me-1"></i>
                                    Pay
                                  </button>
                                  <button
                                    type="button"
                                    className="btn btn-sm btn-info"
                                    onClick={() => openVoucher(row)}
                                  >
                                    <i className="fas fa-receipt me-1"></i>
                                    Voucher
                                  </button>
                                </>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
              {!loading && filteredRows.length > 0 && (
                <div className="fm-table-footer">
                  Showing {filteredRows.length} of {rows.length} students
                </div>
              )}
            </section>
          </>
        )}

        {!activeCard && (
          <div className="alert alert-info mt-2" role="alert">
            <i className="fas fa-info-circle me-2"></i>
            Select a card above to see the students behind that amount.
          </div>
        )}
      </div>

      {/* Pay modal */}
      {payRow && (
        <div className="fm-modal-backdrop" onClick={closePayModal}>
          <div className="fm-modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="d-flex justify-content-between align-items-center mb-3">
              <h5 className="mb-0">Record Payment</h5>
              <button
                type="button"
                className="btn btn-sm btn-outline-secondary"
                onClick={closePayModal}
                disabled={isSaving}
              >
                <i className="fas fa-times"></i>
              </button>
            </div>

            <div className="fm-pay-summary mb-3">
              <div>
                <strong>{payRow.name}</strong>
                <div className="text-muted small">
                  {payRow.rollNumber} &middot; {formatMonthLabel(month)}
                </div>
              </div>
              <div className="text-end">
                <div className="text-muted small">Total fee</div>
                <strong>{formatPKR(payRow.finalFee)}</strong>
              </div>
            </div>

            <form onSubmit={handleSavePayment}>
              <label className="form-label" htmlFor="fm-pay-amount">
                Amount paid
              </label>
              <input
                id="fm-pay-amount"
                type="number"
                min="0"
                max={payRow.finalFee}
                className="form-control"
                value={payAmount}
                onChange={(e) => setPayAmount(e.target.value)}
                autoFocus
              />

              <div className="fm-pay-quick mt-2">
                <button
                  type="button"
                  className="btn btn-sm btn-outline-success"
                  onClick={() => setPayAmount(String(payRow.finalFee))}
                >
                  Mark fully paid
                </button>
                <button
                  type="button"
                  className="btn btn-sm btn-outline-secondary"
                  onClick={() => setPayAmount("0")}
                >
                  Reset to unpaid
                </button>
              </div>

              <div className="fm-pay-remaining mt-3">
                <span>Remaining after this payment</span>
                <strong>{formatPKR(payRemaining)}</strong>
              </div>

              <div className="d-flex justify-content-end gap-2 mt-4">
                <button
                  type="button"
                  className="btn btn-outline-secondary"
                  onClick={closePayModal}
                  disabled={isSaving}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn btn-success"
                  disabled={isSaving}
                >
                  {isSaving ? "Saving..." : "Save payment"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <Footer />
    </Sidebar>
  );
}

export default FeeManagement;