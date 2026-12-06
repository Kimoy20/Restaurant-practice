import { useState, useEffect, useRef } from "react";
import { useParams, Link } from "react-router-dom";
import { supabase } from "../lib/supabase";
import MenuGrid from "../MenuGrid";
import CartDrawer from "../CartDrawer";
import Receipt from "../Receipt";
import CustomerDrawer from "../CustomerDrawer";
import { fetchAllPins } from "../lib/tablePins";

// Generate a deterministic UUID from a string (for consistent table IDs)
function generateDeterministicUUID(str) {
  // Simple hash function to create a consistent UUID-like string
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    const char = str.charCodeAt(i);
    hash = (hash << 5) - hash + char;
    hash = hash & hash; // Convert to 32-bit integer
  }

  // Create a UUID-like format: xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx
  const hex = Math.abs(hash).toString(16).padStart(8, "0");
  const hex2 = Math.abs(hash * 2)
    .toString(16)
    .padStart(4, "0");
  const hex3 = Math.abs(hash * 3)
    .toString(16)
    .padStart(4, "0");
  const hex4 = Math.abs(hash * 4)
    .toString(16)
    .padStart(4, "0");
  const hex5 = Math.abs(hash * 5)
    .toString(16)
    .padStart(12, "0");

  return `${hex}-${hex2}-4${hex3.slice(1)}-${hex4}-${hex5}`;
}

export default function CustomerOrder() {
  const { tableId } = useParams();
  const userRole = localStorage.getItem("user_role");
  const isCustomer = userRole === "customer";

  console.log("CustomerOrder Debug:", {
    userRole,
    isCustomer,
    tableId,
  });
  const [table, setTable] = useState(null);
  const [menuItems, setMenuItems] = useState([]);
  const [cart, setCart] = useState([]);
  const [cartOpen, setCartOpen] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [hasActiveOrder, setHasActiveOrder] = useState(false);
  const [isTakenByOther, setIsTakenByOther] = useState(false);
  const [sessionOrders, setSessionOrders] = useState([]);
  const [isCheckingOut, setIsCheckingOut] = useState(false);
  const [submittedOrder, setSubmittedOrder] = useState(null);
  const [showOrderSuccess, setShowOrderSuccess] = useState(false);
  const menuGridRef = useRef(null);
  const [showQuickScroll, setShowQuickScroll] = useState(false);
  const [isCategoryOpen, setIsCategoryOpen] = useState(false);
  const [customerName, setCustomerName] = useState("");

  // PIN unlock state
  const [pinInput, setPinInput] = useState("");
  const [pinError, setPinError] = useState("");
  const [checkingPin, setCheckingPin] = useState(false);

  const mockMenuItems = [
    {
      id: "p1",
      name: "Kinilaw",
      description: "Fresh tuna ceviche with local citrus.",
      price: 180,
      category: "Pulutan",
      image_url: null,
    },
    {
      id: "p2",
      name: "Pork Sisig",
      description: "Sizzling pork sisig with crispy edges.",
      price: 200,
      category: "Pulutan",
      image_url: null,
    },
    {
      id: "m1",
      name: "Grilled Fish",
      description: "Fresh catch of the day, perfectly grilled.",
      price: 280,
      category: "Main",
      image_url: null,
    },
    {
      id: "d1",
      name: "Coconut Shake",
      description: "Fresh buko shake, refreshingly tropical.",
      price: 120,
      category: "Drinks",
      image_url: null,
    },
  ];

  useEffect(() => {
    const loadData = async () => {
      try {
        if (!supabase) {
          const numericId = tableId.split("-")[1] || "1";
          setTable({
            id: `00000000-0000-4000-8000-${numericId.padStart(12, "0")}`,
            slug: tableId,
            name: tableId === "takeout" ? "Take Out" : `Table ${numericId}`,
          });
          setMenuItems(mockMenuItems);
          setLoading(false);
          return;
        }

        let tableData = null;
        let tableError = null;
        let menuData = null;
        const isTakeout = tableId === "takeout";

        try {
          // Skip table fetching for takeout orders (they don't exist in database)
          if (!isTakeout) {
            const { data: tData, error: tErr } = await supabase
              .from("tables")
              .select("id, slug, name")
              .eq("slug", tableId)
              .single();
            tableData = tData;
            tableError = tErr;
          }

          const { data: mData } = await supabase
            .from("menu_items")
            .select("*")
            .eq("is_available", true);
          menuData = mData;
        } catch (e) {
          console.error("Supabase fetch error:", e);
        }

        let currentTable = tableData;
        if (isTakeout || tableError || !tableData) {
          console.warn("Table fetch issue, using fallback:", tableError);
          // Generate deterministic UUID based on table slug for consistency
          const numericId = tableId.split("-")[1] || "1";
          // Create a deterministic UUID from the table slug
          const deterministicId = generateDeterministicUUID(tableId);
          currentTable = {
            id: deterministicId,
            slug: tableId,
            name: tableId === "takeout" ? "Take Out" : `Table ${numericId}`,
          };
        }
        setTable(currentTable);

        const currentActiveOrders = JSON.parse(
          localStorage.getItem("my_active_orders") || "[]",
        );
        const tableSessionOrders = currentActiveOrders.filter(
          (o) => o.tableId === tableId,
        );
        setSessionOrders(tableSessionOrders);

        // Only query active orders if we have a table ID and it's not takeout
        let activeOrderData = null;
        if (supabase && currentTable?.id && !isTakeout) {
          try {
            const { data } = await supabase
              .from("orders")
              .select("id")
              .eq("table_id", currentTable.id)
              .in("status", ["pending", "preparing", "ready"])
              .limit(1);
            activeOrderData = data;
          } catch (e) {
            console.error("Active order fetch error:", e);
          }
        }

        if (activeOrderData && activeOrderData.length > 0) {
          const activeOrderId = activeOrderData[0].id;
          const isActiveForMe = currentActiveOrders.some(
            (o) => o.id === activeOrderId || o === activeOrderId,
          );

          // Check if user has authenticated via PIN for this table
          const pinAuth = JSON.parse(
            localStorage.getItem("pin_authenticated_tables") || "{}",
          );

          // Try both numeric and slug formats for PIN auth check
          const tableNumericId =
            currentTable?.id?.toString() || tableId?.replace("table-", "");
          const tableSlugId = tableId;

          const isPinAuthenticated =
            pinAuth[tableNumericId]?.authenticated ||
            pinAuth[tableSlugId]?.authenticated ||
            false;

          console.log("PIN auth check:", {
            tableNumericId,
            tableSlugId,
            isPinAuthenticated,
            pinAuthKeys: Object.keys(pinAuth),
          });

          setHasActiveOrder(isActiveForMe || tableSessionOrders.length > 0);
          // Owners can always add orders, customers need PIN auth or active orders
          // Takeout orders don't require PIN authentication
          setIsTakenByOther(
            isCustomer &&
              tableId !== "takeout" &&
              !isActiveForMe &&
              tableSessionOrders.length === 0 &&
              !isPinAuthenticated,
          );
        } else {
          setHasActiveOrder(tableSessionOrders.length > 0);
          setIsTakenByOther(false);
        }

        const savedCustomItems = JSON.parse(
          localStorage.getItem("custom_menu_items") || "[]",
        );

        // Get list of deleted items from localStorage
        const deletedItems = JSON.parse(
          localStorage.getItem("deleted_menu_items") || "[]",
        );

        // Filter out deleted items from database data
        const filteredMenuData = menuData
          ? menuData.filter(
              (item) => item && item.id && !deletedItems.includes(item.id),
            )
          : [];

        if (filteredMenuData && filteredMenuData.length > 0) {
          setMenuItems([...filteredMenuData, ...savedCustomItems]);
        } else {
          setMenuItems([...mockMenuItems, ...savedCustomItems]);
        }
        setLoading(false);
      } catch (err) {
        console.error("Error loading data:", err);
        const savedCustomItems = JSON.parse(
          localStorage.getItem("custom_menu_items") || "[]",
        );
        setMenuItems([...mockMenuItems, ...savedCustomItems]);
        setLoading(false);
      }
    };
    loadData();

    // Subscribe to menu changes for real-time updates
    let menuSubscription = null;
    if (supabase) {
      menuSubscription = supabase
        .channel("menu_changes")
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "menu_items" },
          () => {
            console.log("Menu changed in Supabase, refreshing...");
            loadData();
          },
        )
        .subscribe();
    }

    return () => {
      if (menuSubscription) {
        supabase.removeChannel(menuSubscription);
      }
    };
  }, [tableId]);

  useEffect(() => {
    const onScroll = () => {
      setShowQuickScroll(window.scrollY > 250);
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    if (!isCategoryOpen) return;
    const onKeyDown = (e) => {
      if (e.key === "Escape") setIsCategoryOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isCategoryOpen]);

  // Load customer name from localStorage on component mount
  useEffect(() => {
    const savedCustomerName = localStorage.getItem(`customer_name_${tableId}`);
    if (savedCustomerName) {
      setCustomerName(savedCustomerName);
    }
  }, [tableId]);

  // Save customer name to localStorage whenever it changes
  useEffect(() => {
    if (customerName.trim()) {
      localStorage.setItem(`customer_name_${tableId}`, customerName);
    }
  }, [customerName, tableId]);

  const scrollToTop = () => {
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const scrollToBottom = () => {
    const height = document.documentElement.scrollHeight;
    window.scrollTo({ top: height, behavior: "smooth" });
  };

  const categoryOrder = ["Pulutan", "Main", "Drinks", "Other"];
  const categories = Array.from(
    new Set((menuItems || []).map((i) => i.category || "Other")),
  ).sort((a, b) => {
    const ai = categoryOrder.indexOf(a);
    const bi = categoryOrder.indexOf(b);
    const aRank = ai === -1 ? Number.MAX_SAFE_INTEGER : ai;
    const bRank = bi === -1 ? Number.MAX_SAFE_INTEGER : bi;
    return aRank - bRank;
  });

  const categoryId = (cat) => cat.toLowerCase().replace(/\s+/g, "-");

  const scrollToCategory = (cat) => {
    const el = document.getElementById(categoryId(cat));
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "start" });
    }
    setIsCategoryOpen(false);
  };

  const handleAddNewItem = async (newItem) => {
    let itemToSave = { ...newItem };
    const isNewCustomItem = String(newItem.id).startsWith("custom-");

    // If we have a supabase connection, try to save it there first
    if (supabase && !isCustomer) {
      try {
        console.log("Saving/Updating menu item in Supabase:", newItem);

        // Prepare data for Supabase
        const itemData = { ...newItem };

        // Handle image upload to Supabase Storage if there's a new image file
        if (itemData.image_file) {
          try {
            const file = itemData.image_file;
            const fileExt = file.name.split(".").pop();
            const fileName = `${Date.now()}-${Math.random().toString(36).substring(7)}.${fileExt}`;
            const filePath = `menu-items/${fileName}`;

            // First, check if the bucket exists
            const { data: buckets, error: bucketError } =
              await supabase.storage.listBuckets();
            console.log("Available buckets:", buckets);
            console.log("Bucket error:", bucketError);
            const bucketExists = buckets?.some((b) => b.name === "menu-images");
            console.log("Bucket exists check:", bucketExists);

            if (!bucketExists) {
              console.error(
                "menu-images bucket does not exist in Supabase Storage",
              );
              // Fallback to base64 - wait for it to complete
              const base64Url = await new Promise((resolve) => {
                const reader = new FileReader();
                reader.onloadend = () => resolve(reader.result);
                reader.readAsDataURL(file);
              });
              itemData.image_url = base64Url;
              console.log("Using base64 fallback for image");
            } else {
              // Upload to Supabase Storage
              console.log(
                "Attempting to upload file:",
                file.name,
                file.size,
                "bytes",
              );
              console.log("File path:", filePath);

              const { data: uploadData, error: uploadError } =
                await supabase.storage
                  .from("menu-images")
                  .upload(filePath, file, {
                    cacheControl: "3600",
                    upsert: false,
                  });

              console.log("Upload result:", { uploadData, uploadError });

              if (uploadError) {
                console.error(
                  "Error uploading image to Supabase Storage:",
                  uploadError,
                );
                // Fallback to base64 - wait for it to complete
                const base64Url = await new Promise((resolve) => {
                  const reader = new FileReader();
                  reader.onloadend = () => resolve(reader.result);
                  reader.readAsDataURL(file);
                });
                itemData.image_url = base64Url;
                console.log("Using base64 fallback for image");
              } else {
                // Get public URL
                const { data: urlData } = supabase.storage
                  .from("menu-images")
                  .getPublicUrl(filePath);

                console.log("Public URL data:", urlData);

                if (urlData?.publicUrl) {
                  itemData.image_url = urlData.publicUrl;
                  console.log(
                    "Image uploaded successfully:",
                    urlData.publicUrl,
                  );
                } else {
                  console.error("No public URL returned");
                  // Fallback to base64 - wait for it to complete
                  const base64Url = await new Promise((resolve) => {
                    const reader = new FileReader();
                    reader.onloadend = () => resolve(reader.result);
                    reader.readAsDataURL(file);
                  });
                  itemData.image_url = base64Url;
                  console.log("Using base64 fallback for image");
                }
              }
            }
          } catch (uploadErr) {
            console.error("Error uploading image:", uploadErr);
            // Fallback to base64 - wait for it to complete
            const base64Url = await new Promise((resolve) => {
              const reader = new FileReader();
              reader.onloadend = () => resolve(reader.result);
              reader.readAsDataURL(file);
            });
            itemData.image_url = base64Url;
            console.log("Using base64 fallback for image");
          }
        }

        // Remove 'image_file' as it doesn't exist in the database schema
        const { image_file, ...dataToSync } = itemData;

        // If it's a new item (has 'custom-' ID), let Supabase generate a UUID
        if (isNewCustomItem) {
          delete dataToSync.id;
        }

        // Ensure is_available is true for new items
        if (dataToSync.is_available === undefined) {
          dataToSync.is_available = true;
        }

        const { data, error } = await supabase
          .from("menu_items")
          .upsert([dataToSync])
          .select()
          .single();

        if (error) {
          console.error("Error saving menu item to Supabase:", error);
        } else if (data) {
          console.log("Successfully saved menu item to Supabase:", data);
          itemToSave = data;
        }
      } catch (err) {
        console.error("Unexpected error saving to Supabase:", err);
      }
    }

    // Check if item already exists (by ID) - if so, update it; otherwise add new
    setMenuItems((prev) => {
      const existingIndex = prev.findIndex((item) => item.id === itemToSave.id);
      if (existingIndex >= 0) {
        // Update existing item
        const updated = [...prev];
        updated[existingIndex] = itemToSave;
        return updated;
      } else {
        // Add new item
        return [...prev, itemToSave];
      }
    });

    // Only save to localStorage for NEW custom items (not for edited Supabase items)
    // This prevents duplicates when refreshing the page
    if (isNewCustomItem) {
      const localCustomItems = JSON.parse(
        localStorage.getItem("custom_menu_items") || "[]",
      );
      // Remove any existing item with the same ID
      const filteredItems = localCustomItems.filter(
        (item) => item.id !== itemToSave.id,
      );
      // Add the new item
      localStorage.setItem(
        "custom_menu_items",
        JSON.stringify([...filteredItems, itemToSave]),
      );
    }
  };

  const handleDeleteItem = async (itemId) => {
    console.log("Deleting item:", itemId);

    // Check if this is a custom item (starts with "custom-")
    const isCustomItem = itemId.startsWith("custom-");
    console.log("Is custom item:", isCustomItem);

    // Update local state first
    setMenuItems((prev) => {
      const filtered = prev.filter((item) => item.id !== itemId);
      console.log("Updated menu items count:", filtered.length);
      return filtered;
    });

    // Track deleted items in localStorage
    const deletedItems = JSON.parse(
      localStorage.getItem("deleted_menu_items") || "[]",
    );
    if (!deletedItems.includes(itemId)) {
      deletedItems.push(itemId);
      localStorage.setItem("deleted_menu_items", JSON.stringify(deletedItems));
      console.log("Added to deleted items list:", itemId);
    }

    // Remove from localStorage custom items
    const localCustomItems = JSON.parse(
      localStorage.getItem("custom_menu_items") || "[]",
    );
    const updatedCustomItems = localCustomItems.filter(
      (item) => item.id !== itemId,
    );
    localStorage.setItem(
      "custom_menu_items",
      JSON.stringify(updatedCustomItems),
    );
    console.log("Updated localStorage items:", updatedCustomItems.length);

    // Remove from cart if it exists there
    setCart((prev) => {
      const filtered = prev.filter((item) => item.id !== itemId);
      console.log("Updated cart items:", filtered.length);
      return filtered;
    });

    // Only delete from Supabase if it's NOT a custom item
    if (!isCustomItem && supabase) {
      console.log("Deleting from Supabase...");
      await deleteItemFromSupabase(itemId);
    } else {
      console.log(
        "Skipping Supabase delete (custom item or no supabase connection)",
      );
    }
  };

  const deleteItemFromSupabase = async (itemId) => {
    try {
      console.log("Attempting to delete from Supabase:", itemId);
      const { data, error } = await supabase
        .from("menu_items")
        .delete()
        .eq("id", itemId);

      if (error) {
        console.error("Error deleting item from Supabase:", error);
      } else {
        console.log("Successfully deleted item from Supabase:", itemId, data);
      }
    } catch (error) {
      console.error("Supabase delete error:", error);
    }
  };

  const addToCart = (item) => {
    console.log("addToCart called with item:", item);
    console.log("Current isCustomer:", isCustomer);
    console.log("Current cart before:", cart);

    setCart((prev) => {
      const quantityToAdd = 1; // You can pass actual qty here if needed
      const existing = prev.find((i) => i.id === item.id);
      if (existing)
        return prev.map((i) =>
          i.id === item.id ? { ...i, quantity: i.quantity + 1 } : i,
        );
      return [...prev, { ...item, quantity: 1 }];
    });

    // Don't automatically open cart - let user click My Plate button to view cart
  };

  const updateQuantity = (itemId, qty) => {
    if (qty <= 0) {
      setCart((prev) => prev.filter((i) => i.id !== itemId));
    } else {
      setCart((prev) =>
        prev.map((i) => (i.id === itemId ? { ...i, quantity: qty } : i)),
      );
    }
  };

  const submitOrder = async () => {
    console.log("submitOrder called");
    console.log("table:", table);
    console.log("tableId:", tableId);
    console.log("cart:", cart);
    console.log("cart length:", cart.length);
    console.log("supabase:", supabase);

    if (!table?.id || cart.length === 0) {
      alert("Cannot submit order: missing table or cart is empty.");
      return;
    }

    // Check if we're using a fallback table (not from database) or takeout
    // Fallback tables have deterministic UUIDs or the special takeout ID
    const isFallbackTable =
      tableId === "takeout" || table.id === generateDeterministicUUID(tableId); // Check if it's our deterministic UUID

    console.log("isFallbackTable:", isFallbackTable);
    console.log(
      "generateDeterministicUUID(tableId):",
      generateDeterministicUUID(tableId),
    );
    console.log("table.id:", table.id);

    if (isFallbackTable) {
      // For fallback tables (including takeout), save to both localStorage AND Supabase
      const orderId = crypto.randomUUID();
      const total = cart.reduce(
        (sum, i) => sum + Number(i.price) * i.quantity,
        0,
      );

      const newOrder = {
        id: orderId,
        tableId: tableId,
        items: [...cart],
        timestamp: new Date().toISOString(),
        customerName: customerName.trim() || "Walk-in Customer",
        total: total,
        tableName: table.name,
        orderType: tableId === "takeout" ? "takeout" : "dine_in",
      };

      // Save to localStorage first (always works)
      const myOrders = JSON.parse(
        localStorage.getItem("my_active_orders") || "[]",
      );
      localStorage.setItem(
        "my_active_orders",
        JSON.stringify([...myOrders, newOrder]),
      );

      setSessionOrders((prev) => [...prev, newOrder]);
      setCart([]);
      setCartOpen(false);
      setHasActiveOrder(true);
      setShowOrderSuccess(true);
      setTimeout(() => setShowOrderSuccess(false), 3000);

      // Also try to save to Supabase for cross-device sync (all fallback tables)
      if (supabase) {
        try {
          // Use deterministic UUID for the table
          const tableIdForDb =
            tableId === "takeout"
              ? "00000000-0000-4000-8000-000000000001"
              : table.id; // Use the deterministic UUID we generated

          const orderPayload = {
            id: orderId,
            table_id: tableIdForDb,
            status: "pending",
            customer_name:
              customerName.trim() ||
              (tableId === "takeout"
                ? "Take Out Customer"
                : "Walk-in Customer"),
            order_type: tableId === "takeout" ? "takeout" : "dine_in",
          };

          const { data: orderData, error: orderError } = await supabase
            .from("orders")
            .insert([orderPayload])
            .select()
            .single();

          if (orderError) {
            console.error("Fallback table order Supabase error:", orderError);
            // Don't alert - localStorage save already succeeded
          } else {
            console.log("Fallback table order saved to Supabase ✅", orderData);

            // Save order items if possible
            const itemsToInsert = cart
              .filter((item) => !String(item.id).includes("custom-"))
              .map((item) => ({
                order_id: orderData.id,
                menu_item_id: item.id,
                quantity: item.quantity,
                notes: "",
              }));

            if (itemsToInsert.length > 0) {
              await supabase.from("order_items").insert(itemsToInsert);
            }
          }
        } catch (err) {
          console.error("Fallback table Supabase sync error:", err);
          // Don't alert - localStorage save already succeeded
        }
      }

      return;
    }

    const orderId = crypto.randomUUID();
    const total = cart.reduce(
      (sum, i) => sum + Number(i.price) * i.quantity,
      0,
    );

    // Prepare main order data for Supabase
    const orderPayload = {
      id: orderId,
      table_id: table.id,
      status: "pending",
      customer_name: customerName.trim() || "Walk-in Customer",
      order_type: tableId === "takeout" ? "takeout" : "dine_in",
    };

    console.log(
      "Submitting main order to Supabase with payload:",
      orderPayload,
    );

    try {
      // 1️⃣ Insert main order into orders table
      const { data: orderData, error: orderError } = await supabase
        .from("orders")
        .insert([orderPayload])
        .select()
        .single();

      if (orderError) {
        console.error("Supabase order insert error:", orderError);
        alert(
          `Failed to save order: ${orderError.message || JSON.stringify(orderError)}`,
        );
        return;
      }

      console.log("Main order successfully saved to Supabase ✅", orderData);

      // 2️⃣ Insert each item into order_items table
      // Only insert items that have a valid UUID (not custom- string)
      const itemsToInsert = cart
        .filter((item) => {
          // Simple UUID check: if it contains 'custom-', it's not a valid UUID for Supabase
          const idStr = String(item.id);
          return !idStr.includes("custom-");
        })
        .map((item) => ({
          order_id: orderData.id,
          menu_item_id: item.id,
          quantity: item.quantity,
          notes: "",
        }));

      console.log(
        "Inserting order items (filtered for Supabase):",
        itemsToInsert,
      );

      // Only proceed with insert if there are valid items to save to the DB
      if (itemsToInsert.length > 0) {
        const { error: itemsError } = await supabase
          .from("order_items")
          .insert(itemsToInsert);

        if (itemsError) {
          console.error("Order items insert error:", itemsError);
          // We show an alert but continue because the order is already in 'orders' table
          // and we track everything locally anyway.
          alert(
            `Warning: Some items couldn't be saved to the database: ${itemsError.message}`,
          );
        }
      }

      console.log("Order items successfully saved to Supabase ✅");

      // Save order ID to localStorage to track "ownership"
      const myOrders = JSON.parse(
        localStorage.getItem("my_active_orders") || "[]",
      );
      const newOrder = {
        id: orderId,
        tableId: tableId,
        items: [...cart],
        timestamp: orderPayload.timestamp,
        customerName: customerName.trim() || "Walk-in Customer",
        orderType: tableId === "takeout" ? "takeout" : "dine_in",
      };
      localStorage.setItem(
        "my_active_orders",
        JSON.stringify([...myOrders, newOrder]),
      );

      // Also update manual status to "occupied" so it reflects everywhere
      const manualStatuses = JSON.parse(
        localStorage.getItem("manual_table_statuses") || "{}",
      );
      if (table?.id) {
        manualStatuses[table.id] = "occupied";
        localStorage.setItem(
          "manual_table_statuses",
          JSON.stringify(manualStatuses),
        );
      }

      setSessionOrders((prev) => [...prev, newOrder]);
      setCart([]);
      setCartOpen(false);
      setHasActiveOrder(true);
      setShowOrderSuccess(true);
      setTimeout(() => setShowOrderSuccess(false), 3000);
    } catch (err) {
      console.error("Unexpected error during order submission:", err);
      alert(`Unexpected error: ${err.message || JSON.stringify(err)}`);
    }
  };

  const handleCheckout = () => {
    console.log("Handle checkout initiated. sessionOrders:", sessionOrders);
    if (!sessionOrders || sessionOrders.length === 0) {
      alert("No orders to checkout yet!");
      return;
    }

    // Aggregate ALL items from ALL orders in this session
    const allItems = [];
    const itemMap = new Map();

    sessionOrders.forEach((order) => {
      if (order && order.items) {
        order.items.forEach((item) => {
          if (item && item.id) {
            if (itemMap.has(item.id)) {
              const existing = itemMap.get(item.id);
              existing.quantity += item.quantity || 1;
            } else {
              itemMap.set(item.id, { ...item });
            }
          }
        });
      }
    });

    const finalOrder = {
      id: "BILL-" + tableId + "-" + Date.now().toString().slice(-4),
      items: Array.from(itemMap.values()),
      total: Array.from(itemMap.values()).reduce(
        (sum, i) => sum + i.price * i.quantity,
        0,
      ),
      tableId: tableId,
      tableName:
        table?.name ||
        (tableId === "takeout"
          ? "Take Out"
          : `Table ${tableId.split("-")[1] || ""}`),
      timestamp: new Date().toISOString(),
      customerName:
        customerName.trim() ||
        sessionOrders[0]?.customerName ||
        "Walk-in Customer",
      orderType: tableId === "takeout" ? "takeout" : "dine_in",
    };

    setSubmittedOrder(finalOrder);
    setIsCheckingOut(true);
  };

  const finalizeCheckout = async () => {
    // Record this order globally for sales tracking
    if (submittedOrder) {
      const isTakeout = tableId === "takeout";
      const isFallbackTable =
        tableId === "takeout" ||
        table.id === generateDeterministicUUID(tableId);

      // 1. Save to Supabase for cloud sync (including fallback tables)
      if (supabase) {
        try {
          // Use appropriate table ID for database
          const tableIdForDb = isTakeout
            ? "00000000-0000-4000-8000-000000000001"
            : isFallbackTable
              ? table.id // Use deterministic UUID for fallback tables
              : submittedOrder.tableId;

          const { error } = await supabase.from("completed_orders").insert([
            {
              id: submittedOrder.id,
              table_id: tableIdForDb,
              table_name: submittedOrder.tableName,
              customer_name: submittedOrder.customerName,
              total: submittedOrder.total,
              items: submittedOrder.items,
              timestamp: submittedOrder.timestamp,
              order_type: submittedOrder.orderType || "dine_in",
            },
          ]);

          if (error)
            console.error("Error saving completed order to Supabase:", error);
          else console.log("Completed order synced to cloud ✅");

          // Also update any active orders for this table in Supabase to 'completed'
          if (!isTakeout) {
            await supabase
              .from("orders")
              .update({ status: "completed" })
              .eq("table_id", table.id)
              .in("status", ["pending", "preparing", "ready"]);
          }
        } catch (err) {
          console.error("Unexpected error syncing checkout:", err);
        }
      }

      // 2. Fallback/Local backup (always save to localStorage)
      const globalOrders = JSON.parse(
        localStorage.getItem("global_completed_orders") || "[]",
      );
      localStorage.setItem(
        "global_completed_orders",
        JSON.stringify([...globalOrders, submittedOrder]),
      );
    }

    // Clear local session for THIS table
    const myOrders = JSON.parse(
      localStorage.getItem("my_active_orders") || "[]",
    );
    const remainingOrders = myOrders.filter((o) => o.tableId !== tableId);
    localStorage.setItem("my_active_orders", JSON.stringify(remainingOrders));

    // Clear PIN authentication for this table
    const pinAuth = JSON.parse(
      localStorage.getItem("pin_authenticated_tables") || "{}",
    );
    delete pinAuth[table?.id];
    localStorage.setItem("pin_authenticated_tables", JSON.stringify(pinAuth));

    // Reset manual status if it was occupied
    const manualStatuses = JSON.parse(
      localStorage.getItem("manual_table_statuses") || "{}",
    );
    if (table?.id) {
      delete manualStatuses[table.id];
      localStorage.setItem(
        "manual_table_statuses",
        JSON.stringify(manualStatuses),
      );
    }

    setSubmittedOrder(null);
    setSessionOrders([]);
    setHasActiveOrder(false);
    setIsCheckingOut(false);
    setCustomerName(""); // Clear customer name when done eating
    localStorage.removeItem(`customer_name_${tableId}`); // Also clear from localStorage
    window.location.href = isCustomer ? "/customer-tables" : "/table";
  };

  const cartTotal = cart.reduce(
    (sum, i) => sum + Number(i.price) * i.quantity,
    0,
  );
  const cartCount = cart.reduce((sum, i) => sum + i.quantity, 0);

  if (loading) {
    return (
      <div className="min-h-screen bg-island-page flex items-center justify-center">
        <div className="flex flex-col items-center gap-4">
          <div className="w-16 h-16 rounded-full border-4 border-ocean-100 border-t-ocean-600 animate-spin" />
          <p className="text-ocean-700 font-bold tracking-widest uppercase text-xs">
            Loading Menu
          </p>
        </div>
      </div>
    );
  }

  const handleUnlockPin = async () => {
    setCheckingPin(true);
    setPinError("");
    try {
      const existingPins = JSON.parse(
        localStorage.getItem("table_passwords") || "{}",
      );

      const fetchedPins = await fetchAllPins();

      const targetTableId = table?.id;
      const targetTableNumericId =
        table?.id?.toString() || tableId?.replace("table-", "");

      const correctPin =
        fetchedPins[targetTableId] ||
        fetchedPins[targetTableNumericId] ||
        existingPins[targetTableNumericId] ||
        existingPins[targetTableId];

      if (!correctPin) {
        setPinError("No PIN has been set by the staff for this table.");
        setCheckingPin(false);
        return;
      }

      if (pinInput.trim() === String(correctPin)) {
        const pinAuth = JSON.parse(
          localStorage.getItem("pin_authenticated_tables") || "{}",
        );

        pinAuth[targetTableNumericId] = {
          authenticated: true,
          timestamp: Date.now(),
          tableName: table?.name || tableId,
        };
        pinAuth[tableId] = {
          authenticated: true,
          timestamp: Date.now(),
          tableName: table?.name || tableId,
        };

        localStorage.setItem(
          "pin_authenticated_tables",
          JSON.stringify(pinAuth),
        );
        window.location.reload();
      } else {
        setPinError("Wrong PIN. Please try again.");
      }
    } catch (e) {
      console.error(e);
      setPinError("Error checking PIN.");
    }
    setCheckingPin(false);
  };

  if (isTakenByOther) {
    return (
      <div className="min-h-screen bg-island-page flex flex-col items-center justify-center p-6 text-center">
        <div className="max-w-md bg-white/90 backdrop-blur-xl p-10 rounded-[3rem] border-2 border-white shadow-2xl relative overflow-hidden">
          <div className="absolute top-0 left-0 w-full h-2 bg-gradient-to-r from-sand-400 via-palm to-sand-400"></div>
          <span className="text-7xl mb-6 block">🔒</span>
          <h1 className="text-3xl font-black text-ocean-950 mb-4 tracking-tight">
            Table is taken
          </h1>
          <p className="text-ocean-700 font-medium leading-relaxed mb-6">
            This table currently has an active order. If you're with this group,
            please enter the PIN from your waiter to join!
          </p>

          <div className="mb-8">
            <input
              type="text"
              inputMode="numeric"
              pattern="[0-9]*"
              placeholder="Enter PIN (1–100)"
              value={pinInput}
              onChange={(e) => {
                setPinInput(e.target.value.replace(/[^0-9]/g, ""));
                setPinError("");
              }}
              onKeyDown={(e) => e.key === "Enter" && handleUnlockPin()}
              className="w-full px-5 py-4 rounded-2xl bg-ocean-50 border-2 border-ocean-100 text-center text-xl font-black text-ocean-900 focus:outline-none focus:border-palm tracking-[0.3em] mb-3"
            />
            {pinError && (
              <p className="text-red-500 text-xs font-bold text-center mb-3">
                {pinError}
              </p>
            )}
            <button
              onClick={handleUnlockPin}
              disabled={checkingPin || !pinInput}
              className="w-full btn-primary py-3 rounded-2xl mb-2 disabled:opacity-50"
            >
              {checkingPin ? "Verifying..." : "Unlock Table"}
            </button>
          </div>

          <button
            onClick={() =>
              (window.location.href = isCustomer
                ? "/customer-tables"
                : "/table")
            }
            className="w-full btn-secondary py-4"
          >
            Choose another table
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-island-page">
      {/* Header */}
      <header className="sticky top-0 z-20 bg-white/80 backdrop-blur-xl border-b border-ocean-100/30">
        <div className="max-w-7xl mx-auto px-2 sm:px-6 py-2 sm:py-4 flex items-center justify-between">
          {/* Back Button */}
          <Link
            to={isCustomer ? "/customer-tables" : "/table"}
            className="inline-flex items-center gap-2 text-ocean-700 hover:text-palm font-bold transition-all group"
          >
            <div className="w-8 h-8 sm:w-10 sm:h-10 rounded-xl bg-ocean-50 flex items-center justify-center group-hover:bg-ocean-100 group-hover:-translate-x-1 transition-all">
              <span className="text-base sm:text-xl">←</span>
            </div>
          </Link>

          {/* Table Info & Actions */}
          <div className="text-center flex flex-col items-center gap-2">
            <h1 className="heading-display text-lg sm:text-4xl text-ocean-950 font-black">
              {table?.name || "Siaro Kaw"}
            </h1>

            {/* Customer Name Input - Only for Owners */}
            {userRole === "owner" && (
              <div className="flex items-center gap-1 sm:gap-2 bg-white/60 backdrop-blur-sm rounded-xl px-2 sm:px-4 py-2 border border-white/40">
                <span className="text-[8px] sm:text-[9px] font-black uppercase tracking-widest text-ocean-600">
                  Customer:
                </span>
                <input
                  type="text"
                  placeholder="Enter customer name"
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  className="bg-transparent text-xs sm:text-sm font-bold text-ocean-900 placeholder-ocean-400 focus:outline-none focus:ring-2 focus:ring-palm/30 rounded px-1 sm:px-2 py-1 w-20 sm:w-32"
                />
              </div>
            )}
            {userRole === "owner" && (
              <div className="flex items-center gap-3">
                <div className="flex flex-col gap-1">
                  <p className="text-[8px] font-black uppercase tracking-widest text-ocean-400">
                    Customer
                  </p>
                  <input
                    type="text"
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    placeholder="Enter name..."
                    className="bg-white/50 border border-ocean-100/50 text-xs font-bold text-ocean-900 placeholder-ocean-400 focus:outline-none focus:ring-2 focus:ring-palm/30 rounded-xl px-3 py-1.5 w-24 sm:w-32"
                  />
                </div>
                {tableId !== "takeout" && (
                  <div className="flex flex-col gap-1">
                    <p className="text-[8px] font-black uppercase tracking-widest text-ocean-400">
                      Table PIN
                    </p>
                    <input
                      type="text"
                      inputMode="numeric"
                      placeholder={
                        JSON.parse(
                          localStorage.getItem("table_passwords") || "{}",
                        )[tableId?.replace("table-", "")] || "PIN"
                      }
                      onChange={async (e) => {
                        const val = e.target.value.replace(/[^0-9]/g, "");
                        if (val && val.length <= 3) {
                          const numericId = tableId?.replace("table-", "");
                          const result = await (
                            await import("../lib/tablePins")
                          ).savePin(numericId, val);
                          if (result.ok) {
                            e.target.placeholder = val;
                          }
                        }
                      }}
                      className="bg-white/50 border border-ocean-100/50 text-xs font-bold text-ocean-900 placeholder-ocean-400 focus:outline-none focus:ring-2 focus:ring-palm/30 rounded-xl px-3 py-1.5 w-16 sm:w-20 text-center"
                    />
                  </div>
                )}
              </div>
            )}

            <div className="flex items-center gap-3">
              <p className="text-[8px] sm:text-[10px] text-ocean-400 font-black uppercase tracking-[0.2em]">
                {hasActiveOrder
                  ? "Dugang Order — Add More"
                  : tableId === "takeout"
                    ? "🛍️ Take Out Order"
                    : "Island BBQ & Kitchen"}
              </p>
              {hasActiveOrder && (
                <button
                  onClick={handleCheckout}
                  className="bg-palm/10 text-palm hover:bg-palm hover:text-white px-2 sm:px-3 py-1 rounded-full text-[8px] sm:text-[9px] font-black uppercase tracking-widest transition-all border border-palm/20"
                >
                  {tableId === "takeout"
                    ? "Done Ordering 🛍️"
                    : "Done Eating 🍽️"}
                </button>
              )}
            </div>
          </div>

          <div className="flex items-center gap-3">
            {/* Cart Button - Available for both Customers and Owners */}
            <button
              onClick={() => {
                console.log("Cart button clicked. Current cartOpen:", cartOpen);
                console.log("Current cart:", cart);
                console.log("Current cartCount:", cartCount);
                setCartOpen(true);
              }}
              className="relative inline-flex items-center gap-1 sm:gap-2 bg-gradient-to-br from-ocean-500 via-ocean-600 to-ocean-800 text-white font-black px-3 py-2 sm:px-6 sm:py-3 rounded-2xl shadow-lg border border-white/20 hover:shadow-ocean-200/50 hover:scale-[1.02] active:scale-95 transition-all"
            >
              <span className="text-lg sm:text-xl">🛒</span>
              <span className="hidden sm:inline text-xs uppercase tracking-wider">
                My Plate
              </span>
              {cartCount > 0 && (
                <span className="absolute -top-2 -right-2 flex h-5 w-5 sm:h-6 sm:w-6 items-center justify-center rounded-full bg-palm text-[9px] sm:text-[10px] text-white ring-3 sm:ring-4 ring-white shadow-lg animate-fade-in">
                  {cartCount}
                </span>
              )}
            </button>

            {/* Burger Menu Button - Only for Owners */}
            {userRole === "owner" && (
              <button
                onClick={() => setDrawerOpen(true)}
                className="w-8 h-8 sm:w-12 sm:h-12 rounded-2xl bg-white/40 backdrop-blur-xl flex flex-col items-center justify-center gap-1 hover:bg-ocean-50/80 transition-all border border-ocean-100/50 group shadow-sm ml-1 sm:ml-2"
              >
                <div className="w-3 sm:w-5 h-[2px] sm:h-[2.5px] bg-ocean-900 rounded-full group-hover:bg-palm transition-colors"></div>
                <div className="w-3 sm:w-5 h-[2px] sm:h-[2.5px] bg-ocean-900 rounded-full group-hover:bg-palm transition-colors"></div>
                <div className="w-2 sm:w-3 h-[2px] sm:h-[2.5px] bg-ocean-900 rounded-full self-start ml-2 sm:ml-3 group-hover:bg-palm transition-colors mt-[-1px]"></div>
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Menu Content */}
      <main className="max-w-7xl mx-auto px-2 sm:px-6 py-6 sm:py-12 relative">
        {showOrderSuccess && (
          <div className="fixed top-20 sm:top-24 left-1/2 -translate-x-1/2 z-50 bg-palm text-white px-4 sm:px-6 py-2 sm:py-3 rounded-2xl shadow-2xl flex items-center gap-2 sm:gap-3 border-2 border-white/20 animate-bounce">
            <span className="text-lg sm:text-xl">✅</span>
            <span className="text-[10px] sm:text-xs font-black uppercase tracking-widest">
              {tableId === "takeout"
                ? "Take Out order sent!"
                : "Order sent to kitchen!"}
            </span>
          </div>
        )}
        <MenuGrid
          items={menuItems}
          onAdd={addToCart}
          onAddNewItem={isCustomer ? undefined : handleAddNewItem}
          onDeleteItem={isCustomer ? undefined : handleDeleteItem}
          onOpenAddForm={menuGridRef}
        />

        {/* Debug Info - Only show on desktop */}
        <div className="hidden sm:block fixed bottom-4 left-4 bg-black/80 text-white p-2 rounded text-xs">
          Debug: isCustomer={isCustomer.toString()}, onAdd=
          {isCustomer ? "undefined" : "addToCart"}
        </div>
      </main>

      {/* Cart Drawer */}
      <CartDrawer
        open={cartOpen}
        onClose={() => setCartOpen(false)}
        cart={cart}
        sessionOrders={sessionOrders}
        onUpdateQty={updateQuantity}
        onSubmit={submitOrder}
        orderType={tableId === "takeout" ? "takeout" : "dine_in"}
      />

      {/* Receipt View */}
      {submittedOrder && (
        <Receipt order={submittedOrder} onClose={finalizeCheckout} />
      )}

      {/* Customer Drawer */}
      <CustomerDrawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        tableId={tableId}
      />

      {(showQuickScroll || categories.length > 1 || !isCustomer) &&
        !cartOpen && (
          <div className="fixed right-2 sm:right-4 bottom-4 sm:bottom-6 z-40 flex flex-col gap-2 items-end">
            {/* Add Menu Item Button - only for Owners */}
            {!isCustomer && (
              <button
                type="button"
                onClick={() => menuGridRef.current?.()}
                className="h-10 sm:h-12 px-3 sm:px-4 rounded-2xl bg-emerald-500 text-white shadow-lg font-black hover:bg-emerald-600 transition-all active:scale-95 text-xs sm:text-sm flex items-center gap-2"
                title="Add Menu Item"
              >
                <span className="text-base sm:text-lg">+Add</span>
                <span className="hidden sm:inline">Add Item</span>
              </button>
            )}
            {categories.length > 1 && (
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setIsCategoryOpen((v) => !v)}
                  className="h-10 sm:h-12 px-3 sm:px-4 rounded-2xl bg-white/85 backdrop-blur-xl border border-ocean-100/60 shadow-island-sm text-ocean-900 font-black hover:bg-white transition-all active:scale-95 text-xs sm:text-sm"
                  aria-label="Open categories"
                  aria-expanded={isCategoryOpen}
                  title="Categories"
                >
                  Categories
                </button>

                {isCategoryOpen && (
                  <div className="absolute right-0 bottom-14 w-40 sm:w-48 bg-white/95 backdrop-blur-xl border border-ocean-100/60 rounded-2xl shadow-xl overflow-hidden">
                    {categories.map((cat) => (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => scrollToCategory(cat)}
                        className="w-full text-left px-3 sm:px-4 py-2 sm:py-3 text-xs font-black uppercase tracking-widest text-ocean-800 hover:bg-ocean-50 transition-colors"
                      >
                        {cat}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {showQuickScroll && (
              <>
                <button
                  type="button"
                  onClick={scrollToTop}
                  className="w-10 h-10 sm:w-12 sm:h-12 rounded-2xl bg-white/85 backdrop-blur-xl border border-ocean-100/60 shadow-island-sm text-ocean-900 font-black hover:bg-white transition-all active:scale-95"
                  aria-label="Scroll to top"
                  title="Top"
                >
                  ↑
                </button>
                <button
                  type="button"
                  onClick={scrollToBottom}
                  className="w-10 h-10 sm:w-12 sm:h-12 rounded-2xl bg-white/85 backdrop-blur-xl border border-ocean-100/60 shadow-island-sm text-ocean-900 font-black hover:bg-white transition-all active:scale-95"
                  aria-label="Scroll to bottom"
                  title="Bottom"
                >
                  ↓
                </button>
              </>
            )}
          </div>
        )}

      {isCategoryOpen && !isCustomer && !cartOpen && (
        <button
          type="button"
          className="fixed inset-0 z-30 cursor-default"
          aria-label="Close categories"
          onClick={() => setIsCategoryOpen(false)}
        />
      )}
    </div>
  );
}
