import { useState, useEffect } from "react";
import { savePin, clearPin, fetchAllPins } from "./lib/tablePins";
import { supabase } from "./lib/supabase";

export default function AdminDrawer({ open, onClose }) {
  const [stats, setStats] = useState({ totalOrders: 0, totalIncome: 0 });
  const [history, setHistory] = useState([]);
  const [showHistory, setShowHistory] = useState(false);
  const [showPinManagement, setShowPinManagement] = useState(false);
  const [pins, setPins] = useState({});
  const [pinInputs, setPinInputs] = useState({});
  const [expenses, setExpenses] = useState([]);
  const [showExpenseForm, setShowExpenseForm] = useState(false);
  const [newExpense, setNewExpense] = useState({
    description: "",
    amount: "",
    category: "supplies",
  });
  const [timeFilter, setTimeFilter] = useState("month"); // day, week, month

  useEffect(() => {
    let orderSubscription = null;

    if (open) {
      loadSalesData();
      loadPins();
      loadExpenses();

      // Subscribe to new completed orders for real-time dashboard updates
      if (supabase) {
        orderSubscription = supabase
          .channel("completed_orders_sync")
          .on(
            "postgres_changes",
            { event: "INSERT", schema: "public", table: "completed_orders" },
            () => {
              console.log("New order completed, updating dashboard...");
              loadSalesData();
            },
          )
          .subscribe();
      }
    } else {
      setShowHistory(false);
      setShowPinManagement(false);
    }

    return () => {
      if (orderSubscription) supabase.removeChannel(orderSubscription);
    };
  }, [open]);

  const loadSalesData = async () => {
    let supabaseOrders = [];
    let localOrders = [];

    // Fetch from Supabase
    if (supabase) {
      try {
        const { data, error } = await supabase
          .from("completed_orders")
          .select("*")
          .order("timestamp", { ascending: false });

        if (!error && data) {
          // Map Supabase columns to the camelCase keys used in the UI
          supabaseOrders = data.map((o) => ({
            id: o.id,
            tableId: o.table_id,
            tableName: o.table_name,
            customerName: o.customer_name,
            total: Number(o.total),
            items: o.items,
            timestamp: o.timestamp,
            orderType: o.order_type || "dine_in",
          }));
        }
      } catch (err) {
        console.error("Error fetching sales from Supabase:", err);
      }
    }

    // Fetch from localStorage (for takeout orders and fallback)
    try {
      localOrders = JSON.parse(
        localStorage.getItem("global_completed_orders") || "[]",
      );
    } catch (err) {
      console.error("Error fetching local orders:", err);
    }

    // Merge both sources, avoiding duplicates by order ID
    const orderMap = new Map();

    // Add Supabase orders first
    supabaseOrders.forEach((order) => {
      orderMap.set(order.id, order);
    });

    // Add local orders (will override if same ID exists)
    localOrders.forEach((order) => {
      orderMap.set(order.id, order);
    });

    // Convert back to array and sort by timestamp (newest first)
    const globalOrders = Array.from(orderMap.values()).sort(
      (a, b) => new Date(b.timestamp) - new Date(a.timestamp),
    );

    const income = globalOrders.reduce(
      (sum, order) => sum + (order.total || 0),
      0,
    );

    setStats({
      totalOrders: globalOrders.length,
      totalIncome: income,
    });
    setHistory(globalOrders);
  };

  const loadPins = async () => {
    const fetchedPins = await fetchAllPins();
    setPins(fetchedPins);
    setPinInputs(fetchedPins);
  };

  // Load expenses from localStorage
  const loadExpenses = () => {
    try {
      const savedExpenses = JSON.parse(
        localStorage.getItem("business_expenses") || "[]",
      );
      setExpenses(savedExpenses);
    } catch (err) {
      console.error("Error loading expenses:", err);
      setExpenses([]);
    }
  };

  // Save expenses to localStorage
  const saveExpenses = (newExpenses) => {
    try {
      localStorage.setItem("business_expenses", JSON.stringify(newExpenses));
      setExpenses(newExpenses);
    } catch (err) {
      console.error("Error saving expenses:", err);
    }
  };

  // Add new expense
  const addExpense = () => {
    if (!newExpense.description || !newExpense.amount) return;

    const expense = {
      id: Date.now().toString(),
      description: newExpense.description,
      amount: parseFloat(newExpense.amount),
      category: newExpense.category,
      timestamp: new Date().toISOString(),
    };

    const updatedExpenses = [...expenses, expense];
    saveExpenses(updatedExpenses);
    setNewExpense({ description: "", amount: "", category: "supplies" });
    setShowExpenseForm(false);
  };

  // Delete expense
  const deleteExpense = (expenseId) => {
    const updatedExpenses = expenses.filter((e) => e.id !== expenseId);
    saveExpenses(updatedExpenses);
  };

  // Calculate income and expenses for different time periods
  const getTimeFilteredData = () => {
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const weekAgo = new Date(today.getTime() - 7 * 24 * 60 * 60 * 1000);
    const monthAgo = new Date(today.getTime() - 30 * 24 * 60 * 60 * 1000);

    let filteredOrders = history;
    let filteredExpenses = expenses;

    if (timeFilter === "day") {
      filteredOrders = history.filter((o) => new Date(o.timestamp) >= today);
      filteredExpenses = expenses.filter((e) => new Date(e.timestamp) >= today);
    } else if (timeFilter === "week") {
      filteredOrders = history.filter((o) => new Date(o.timestamp) >= weekAgo);
      filteredExpenses = expenses.filter(
        (e) => new Date(e.timestamp) >= weekAgo,
      );
    } else if (timeFilter === "month") {
      filteredOrders = history.filter((o) => new Date(o.timestamp) >= monthAgo);
      filteredExpenses = expenses.filter(
        (e) => new Date(e.timestamp) >= monthAgo,
      );
    }

    const income = filteredOrders.reduce(
      (sum, order) => sum + (order.total || 0),
      0,
    );
    const totalExpenses = filteredExpenses.reduce(
      (sum, expense) => sum + (expense.amount || 0),
      0,
    );
    const netIncome = income - totalExpenses;

    return {
      income,
      expenses: totalExpenses,
      netIncome,
      orderCount: filteredOrders.length,
      expenseCount: filteredExpenses.length,
    };
  };

  const handlePinChange = (tableId, value) => {
    setPinInputs((prev) => ({ ...prev, [tableId]: value }));
  };

  const saveTablePin = async (tableId) => {
    const pin = pinInputs[tableId];
    if (pin && pin.trim()) {
      await savePin(tableId, pin.trim());
      await loadPins();
    }
  };

  const removeTablePin = async (tableId) => {
    await clearPin(tableId);
    await loadPins();
  };

  return (
    <>
      {open && (
        <div
          className="fixed inset-0 bg-ocean-900/40 backdrop-blur-md z-[60] animate-fade-in"
          onClick={onClose}
        />
      )}
      <div
        className={`fixed top-0 left-0 h-full w-full max-w-sm bg-gradient-to-b from-ocean-950 to-ocean-900 text-white z-[70] transition-transform duration-500 ease-out shadow-2xl ${
          open ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <div className="p-8 h-full flex flex-col">
          {/* Header */}
          <div className="flex justify-between items-center mb-10">
            <div>
              <h2 className="text-2xl font-black tracking-tight text-palm">
                {showPinManagement
                  ? "PIN Management"
                  : showHistory
                    ? "Order History"
                    : "Sales Dashboard"}
              </h2>
              <p className="text-[10px] font-black uppercase tracking-[0.2em] text-ocean-400 mt-1">
                Management Console
              </p>
            </div>
            <button
              onClick={onClose}
              className="w-10 h-10 rounded-xl bg-white/5 flex items-center justify-center hover:bg-white/10 transition-all font-black"
            >
              ✕
            </button>
          </div>

          <div className="flex-1 overflow-y-auto pr-2 custom-scrollbar">
            {!showHistory && !showPinManagement ? (
              /* Summary View */
              <div className="space-y-6 animate-fade-in-up">
                {/* Time Filter */}
                <div className="flex gap-2 mb-4">
                  <button
                    onClick={() => setTimeFilter("day")}
                    className={`flex-1 py-2 px-3 rounded-xl text-xs font-black uppercase tracking-wider transition-all ${
                      timeFilter === "day"
                        ? "bg-palm text-white"
                        : "bg-white/5 text-ocean-400 hover:bg-white/10"
                    }`}
                  >
                    Today
                  </button>
                  <button
                    onClick={() => setTimeFilter("week")}
                    className={`flex-1 py-2 px-3 rounded-xl text-xs font-black uppercase tracking-wider transition-all ${
                      timeFilter === "week"
                        ? "bg-palm text-white"
                        : "bg-white/5 text-ocean-400 hover:bg-white/10"
                    }`}
                  >
                    Week
                  </button>
                  <button
                    onClick={() => setTimeFilter("month")}
                    className={`flex-1 py-2 px-3 rounded-xl text-xs font-black uppercase tracking-wider transition-all ${
                      timeFilter === "month"
                        ? "bg-palm text-white"
                        : "bg-white/5 text-ocean-400 hover:bg-white/10"
                    }`}
                  >
                    Month
                  </button>
                </div>

                {/* Income/Expense Summary */}
                {(() => {
                  const data = getTimeFilteredData();
                  return (
                    <>
                      <div className="bg-gradient-to-br from-palm/20 to-transparent rounded-[2rem] p-6 border border-palm/20">
                        <p className="text-[10px] font-black uppercase tracking-[0.3em] text-palm/80 mb-2">
                          Income ({timeFilter})
                        </p>
                        <h3 className="text-4xl font-black text-white">
                          ₱{data.income.toFixed(0)}
                        </h3>
                        <p className="text-xs text-ocean-400 mt-1">
                          {data.orderCount} orders
                        </p>
                      </div>

                      <div className="bg-gradient-to-br from-red-500/20 to-transparent rounded-[2rem] p-6 border border-red-500/20">
                        <p className="text-[10px] font-black uppercase tracking-[0.3em] text-red-400/80 mb-2">
                          Expenses ({timeFilter})
                        </p>
                        <h3 className="text-4xl font-black text-white">
                          ₱{data.expenses.toFixed(0)}
                        </h3>
                        <p className="text-xs text-ocean-400 mt-1">
                          {data.expenseCount} expenses
                        </p>
                      </div>

                      <div
                        className={`rounded-[2rem] p-6 border ${
                          data.netIncome >= 0
                            ? "bg-gradient-to-br from-emerald-500/20 to-transparent border-emerald-500/20"
                            : "bg-gradient-to-br from-red-500/20 to-transparent border-red-500/20"
                        }`}
                      >
                        <p
                          className={`text-[10px] font-black uppercase tracking-[0.3em] mb-2 ${
                            data.netIncome >= 0
                              ? "text-emerald-400/80"
                              : "text-red-400/80"
                          }`}
                        >
                          Net Income ({timeFilter})
                        </p>
                        <h3
                          className={`text-4xl font-black ${
                            data.netIncome >= 0
                              ? "text-emerald-400"
                              : "text-red-400"
                          }`}
                        >
                          ₱{data.netIncome.toFixed(0)}
                        </h3>
                      </div>
                    </>
                  );
                })()}

                {/* Expense Management */}
                <div className="bg-white/5 rounded-[2rem] p-6 border border-white/10">
                  <div className="flex justify-between items-center mb-4">
                    <h3 className="text-lg font-black text-white">Expenses</h3>
                    <button
                      onClick={() => setShowExpenseForm(!showExpenseForm)}
                      className="px-4 py-2 bg-palm text-white rounded-xl text-xs font-black hover:bg-palm/80 transition-all"
                    >
                      {showExpenseForm ? "Cancel" : "+ Add"}
                    </button>
                  </div>

                  {showExpenseForm && (
                    <div className="mb-4 space-y-3">
                      <input
                        type="text"
                        placeholder="Description"
                        value={newExpense.description}
                        onChange={(e) =>
                          setNewExpense({
                            ...newExpense,
                            description: e.target.value,
                          })
                        }
                        className="w-full px-3 py-2 rounded-xl bg-white/10 border border-white/20 text-white text-sm focus:outline-none focus:border-palm"
                      />
                      <div className="flex gap-2">
                        <input
                          type="number"
                          placeholder="Amount (₱)"
                          value={newExpense.amount}
                          onChange={(e) =>
                            setNewExpense({
                              ...newExpense,
                              amount: e.target.value,
                            })
                          }
                          className="flex-1 px-3 py-2 rounded-xl bg-white/10 border border-white/20 text-white text-sm focus:outline-none focus:border-palm"
                        />
                        <select
                          value={newExpense.category}
                          onChange={(e) =>
                            setNewExpense({
                              ...newExpense,
                              category: e.target.value,
                            })
                          }
                          className="px-3 py-2 rounded-xl bg-white/10 border border-white/20 text-white text-sm focus:outline-none focus:border-palm"
                        >
                          <option value="supplies">Supplies</option>
                          <option value="utilities">Utilities</option>
                          <option value="rent">Rent</option>
                          <option value="salaries">Salaries</option>
                          <option value="other">Other</option>
                        </select>
                      </div>
                      <button
                        onClick={addExpense}
                        className="w-full py-2 bg-palm text-white rounded-xl text-sm font-black hover:bg-palm/80 transition-all"
                      >
                        Save Expense
                      </button>
                    </div>
                  )}

                  <div className="space-y-2 max-h-60 overflow-y-auto">
                    {expenses.length === 0 ? (
                      <p className="text-center text-ocean-400 text-sm py-4">
                        No expenses yet
                      </p>
                    ) : (
                      expenses
                        .slice()
                        .reverse()
                        .map((expense) => (
                          <div
                            key={expense.id}
                            className="flex justify-between items-center p-3 bg-white/5 rounded-xl"
                          >
                            <div className="flex-1">
                              <p className="text-sm font-bold text-white">
                                {expense.description}
                              </p>
                              <p className="text-xs text-ocean-400">
                                {expense.category} •{" "}
                                {new Date(
                                  expense.timestamp,
                                ).toLocaleDateString()}
                              </p>
                            </div>
                            <div className="flex items-center gap-2">
                              <span className="text-sm font-black text-red-400">
                                -₱{expense.amount.toFixed(0)}
                              </span>
                              <button
                                onClick={() => deleteExpense(expense.id)}
                                className="text-red-400 hover:text-red-300 text-xs"
                              >
                                ✕
                              </button>
                            </div>
                          </div>
                        ))
                    )}
                  </div>
                </div>

                <button
                  onClick={() => setShowPinManagement(true)}
                  className="w-full text-left bg-white/5 rounded-[2rem] p-8 border border-white/10 relative overflow-hidden group hover:bg-white/10 transition-all"
                >
                  <div className="absolute top-0 right-0 p-4 opacity-10 group-hover:opacity-20 transition-all text-4xl group-hover:translate-x-1 group-hover:-translate-y-1">
                    🔑
                  </div>
                  <p className="text-[10px] font-black uppercase tracking-[0.3em] text-ocean-400 mb-2">
                    Table PINs
                  </p>
                  <h3 className="text-2xl font-black text-white mb-2">
                    Manage Access
                  </h3>
                  <div className="flex items-center gap-2 text-palm text-[9px] font-black uppercase tracking-widest">
                    <span>Set PINs</span>
                    <span className="group-hover:translate-x-1 transition-transform">
                      →
                    </span>
                  </div>
                </button>

                <button
                  onClick={() => setShowHistory(true)}
                  className="w-full text-left bg-white/5 rounded-[2rem] p-8 border border-white/10 relative overflow-hidden group hover:bg-white/10 transition-all"
                >
                  <div className="absolute top-0 right-0 p-4 opacity-10 group-hover:opacity-20 transition-all text-4xl group-hover:translate-x-1 group-hover:-translate-y-1">
                    🧾
                  </div>
                  <p className="text-[10px] font-black uppercase tracking-[0.3em] text-ocean-400 mb-2">
                    Total Orders
                  </p>
                  <h3 className="text-5xl font-black text-white">
                    {stats.totalOrders}
                  </h3>
                  <div className="mt-4 flex items-center gap-2 text-palm text-[9px] font-black uppercase tracking-widest">
                    <span>View Details</span>
                    <span className="group-hover:translate-x-1 transition-transform">
                      →
                    </span>
                  </div>
                </button>
              </div>
            ) : showPinManagement ? (
              /* PIN Management View */
              <div className="space-y-4 animate-fade-in-up">
                <button
                  onClick={() => setShowPinManagement(false)}
                  className="mb-4 text-[10px] font-black uppercase tracking-[0.2em] text-ocean-400 hover:text-palm flex items-center gap-2 transition-colors"
                >
                  ← Back to Summary
                </button>

                <div className="space-y-3">
                  {["1", "2", "3", "4", "5", "6"].map((tableId) => (
                    <div
                      key={tableId}
                      className="bg-white/5 rounded-2xl p-4 border border-white/10"
                    >
                      <div className="flex items-center justify-between mb-3">
                        <h4 className="font-black text-white uppercase tracking-wider text-sm">
                          Table {tableId}
                        </h4>
                        {pins[tableId] && (
                          <span className="text-xs px-2 py-1 bg-palm/20 text-palm rounded-full font-black">
                            🔑 Protected
                          </span>
                        )}
                      </div>

                      <div className="flex gap-2">
                        <input
                          type="text"
                          inputMode="numeric"
                          pattern="[0-9]*"
                          placeholder="Enter PIN (1-100)"
                          value={pinInputs[tableId] || ""}
                          onChange={(e) =>
                            handlePinChange(
                              tableId,
                              e.target.value.replace(/[^0-9]/g, ""),
                            )
                          }
                          className="flex-1 px-3 py-2 rounded-xl bg-white/10 border border-white/20 text-white text-center font-black focus:outline-none focus:border-palm text-sm"
                        />
                        <button
                          onClick={() => saveTablePin(tableId)}
                          className="px-4 py-2 bg-palm text-white rounded-xl font-black text-xs hover:bg-palm/80 transition-all"
                        >
                          Set
                        </button>
                        {pins[tableId] && (
                          <button
                            onClick={() => removeTablePin(tableId)}
                            className="px-4 py-2 bg-red-500/20 text-red-400 rounded-xl font-black text-xs hover:bg-red-500/30 transition-all"
                          >
                            Remove
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>

                <div className="mt-6 p-4 bg-amber-500/10 rounded-2xl border border-amber-500/20">
                  <p className="text-xs font-medium text-amber-400">
                    💡 PINs allow customers to access specific tables. Share the
                    PIN with customers who need access to their table.
                  </p>
                </div>
              </div>
            ) : (
              /* History List View */
              <div className="space-y-4 animate-fade-in-right">
                <button
                  onClick={() => setShowHistory(false)}
                  className="mb-4 text-[10px] font-black uppercase tracking-[0.2em] text-ocean-400 hover:text-palm flex items-center gap-2 transition-colors"
                >
                  ← Back to Summary
                </button>

                {history.length === 0 ? (
                  <div className="py-20 text-center opacity-30">
                    <p className="text-sm font-bold uppercase tracking-widest">
                      No orders yet
                    </p>
                  </div>
                ) : (
                  history.map((order, idx) => {
                    console.log(`Debug - Order ${idx}:`, order); // Debug line
                    return (
                      <div
                        key={idx}
                        className="bg-white/5 rounded-3xl p-5 border border-white/10 hover:border-white/20 transition-all"
                      >
                        <div className="flex justify-between items-start mb-4">
                          <div>
                            <div className="flex items-center gap-2">
                              <h4 className="font-black text-palm uppercase tracking-wider text-sm">
                                {order.tableName || "Unknown Table"}
                              </h4>
                              {order.orderType === "takeout" && (
                                <span className="text-[9px] px-2 py-0.5 bg-orange-500/20 text-orange-400 rounded-full font-black uppercase tracking-wider">
                                  🛍️ Takeout
                                </span>
                              )}
                            </div>
                            <p className="text-xs font-bold text-white mb-1">
                              {order.customerName || "Walk-in Customer"}
                            </p>
                            <p className="text-[10px] text-ocean-500 font-medium">
                              {new Date(order.timestamp).toLocaleTimeString(
                                [],
                                {
                                  hour: "2-digit",
                                  minute: "2-digit",
                                },
                              )}{" "}
                              • {new Date(order.timestamp).toLocaleDateString()}
                            </p>
                          </div>
                          <span className="text-sm font-black text-white px-3 py-1 bg-white/5 rounded-full">
                            ₱{order.total?.toFixed(0)}
                          </span>
                        </div>

                        <div className="space-y-1 opacity-70 border-t border-white/5 pt-3">
                          {order.items.map((item, iIdx) => (
                            <div
                              key={iIdx}
                              className="flex justify-between text-[10px] font-medium tracking-tight"
                            >
                              <span className="text-ocean-200">
                                {item.quantity}× {item.name}
                              </span>
                              <span className="text-ocean-400">
                                ₱{(item.price * item.quantity).toFixed(0)}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            )}
          </div>

          {/* Footer */}
          {!showHistory && !showPinManagement && (
            <div className="pt-8 border-t border-white/10 mt-auto flex flex-col gap-4">
              <button
                onClick={async () => {
                  if (
                    confirm(
                      "Are you sure you want to clear all sales data? This will delete records from the cloud too!",
                    )
                  ) {
                    if (supabase) {
                      const { error } = await supabase
                        .from("completed_orders")
                        .delete()
                        .neq("id", "0");
                      if (error)
                        console.error(
                          "Error clearing Supabase history:",
                          error,
                        );
                    }
                    localStorage.removeItem("global_completed_orders");
                    setStats({ totalOrders: 0, totalIncome: 0 });
                    setHistory([]);
                  }
                }}
                className="w-full py-4 text-[10px] font-black uppercase tracking-widest text-ocean-500 hover:text-red-400 transition-colors"
              >
                Clear Sales History
              </button>
              <button
                onClick={() => {
                  localStorage.removeItem("current_user");
                  window.location.href = "/login";
                }}
                className="w-full py-4 rounded-xl bg-red-500/10 text-red-500 border border-red-500/20 hover:bg-red-500 hover:text-white transition-all text-xs font-black uppercase tracking-widest flex items-center justify-center gap-2"
              >
                Log Out
              </button>
              <p className="text-center text-[9px] text-ocean-600 mt-2 uppercase tracking-tighter">
                Authorized Personnel Only
              </p>
            </div>
          )}
        </div>
      </div>
    </>
  );
}
