import { useCallback, useEffect, useState } from "react";
import { Alert, Pressable, StyleSheet, Text, View } from "react-native";
import { useFocusEffect } from "@react-navigation/native";
import { api, fetchAll } from "../api/client";
import { printInvoicePdf, saveInvoicePdf, shareInvoicePdf } from "../api/invoices";
import { Button, Card, Empty, FormModal, Header, Input, Loading, Page, SearchInput, confirmAction } from "../components/UI";
import { colors } from "../theme";
import { calculateLines, getApiMessage, isInterstate, money } from "../utils/money";

function localDate(date = new Date()) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function dateFromValue(value) {
  const [year, month, day] = value.split("-").map(Number);
  return new Date(year, month - 1, day);
}

function calendarDays(date) {
  const days = Array(new Date(date.getFullYear(), date.getMonth(), 1).getDay()).fill(null);
  const count = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();
  for (let day = 1; day <= count; day += 1) days.push(day);
  while (days.length % 7) days.push(null);
  return days;
}

function isValidDateValue(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function itemGstRate(line, product) {
  const hasSplitRates = [line.cgst_rate, line.sgst_rate, line.igst_rate]
    .some((rate) => rate !== "" && rate != null);
  if (hasSplitRates) {
    return [line.cgst_rate, line.sgst_rate, line.igst_rate]
      .reduce((total, rate) => total + Number(rate || 0), 0);
  }
  return Number(line.gst_rate === "" ? product?.gst_rate || 0 : line.gst_rate);
}

export function InvoiceListScreen({ navigation, route }) {
  const [rows, setRows] = useState([]);
  const [busy, setBusy] = useState(true);
  const [search, setSearch] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    setBusy(true);
    try {
      const params = { search, ...(from ? { from } : {}), ...(to ? { to } : {}) };
      setRows(await fetchAll("invoices/", params));
      setError("");
    } catch (issue) {
      setError(getApiMessage(issue));
    } finally {
      setBusy(false);
    }
  }, [from, search, to]);
  useFocusEffect(useCallback(() => { load(); }, [load]));
  useEffect(() => {
    if (route.params?.invoiceId) {
      const stackNavigation = navigation.getParent();
      if (!stackNavigation) {
        setError("Invoice navigation is unavailable. Return to the workspace and try again.");
        return;
      }
      stackNavigation.navigate("InvoiceDetails", { invoiceId: route.params.invoiceId });
      navigation.setParams({ invoiceId: undefined });
    }
  }, [navigation, route.params?.invoiceId]);

  function openInvoice(invoiceId) {
    const stackNavigation = navigation.getParent();
    if (!stackNavigation) {
      setError("Invoice navigation is unavailable. Return to the workspace and try again.");
      return;
    }
    stackNavigation.navigate("InvoiceDetails", { invoiceId });
  }

  function openInvoiceForm() {
    const stackNavigation = navigation.getParent();
    if (!stackNavigation) {
      setError("Invoice navigation is unavailable. Return to the workspace and try again.");
      return;
    }
    stackNavigation.navigate("InvoiceForm");
  }

  return (
    <Page>
      <Header title="Invoices" subtitle="Search, review, and share your tax invoices." right={<Pressable accessibilityRole="button" style={styles.addButton} onPress={openInvoiceForm}><Text style={styles.addText}>＋ New</Text></Pressable>} />
      <SearchInput value={search} onChangeText={setSearch} placeholder="Invoice number or customer" />
      <View style={styles.filters}>
        <Input label="From date" value={from} onChangeText={setFrom} placeholder="YYYY-MM-DD" autoCapitalize="none" style={styles.dateInput} />
        <Input label="To date" value={to} onChangeText={setTo} placeholder="YYYY-MM-DD" autoCapitalize="none" style={styles.dateInput} />
      </View>
      {!!error && <Text style={styles.error}>{error}</Text>}
      {busy ? <Loading label="Loading invoices…" /> : rows.length ? rows.map((invoice) => (
        <Card key={invoice.id} onPress={() => openInvoice(invoice.id)} style={styles.invoice}>
          <View style={styles.invoiceTop}><Text style={styles.number}>{invoice.invoice_number}</Text><Text style={styles.amount}>{money(invoice.grand_total)}</Text></View>
          <Text style={styles.customer}>{invoice.customer_name || "Unnamed customer"}</Text>
          <View style={styles.bottomRow}>
            <Text style={styles.date}>{invoice.invoice_date} · {invoice.place_of_supply || "Supply location not set"}</Text>
            <View style={styles.badge}><Text style={styles.badgeText}>ISSUED</Text></View>
          </View>
        </Card>
      )) : <Empty title="No invoices found" subtitle="Try different filters or create your first invoice." />}
    </Page>
  );
}

export function InvoiceDetailsScreen({ navigation, route }) {
  const invoiceId = route.params?.invoiceId;
  const [invoice, setInvoice] = useState(null);
  const [busy, setBusy] = useState(true);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    if (!invoiceId) {
      setError("The invoice could not be opened because its ID is missing. Return to the invoice list and try again.");
      setBusy(false);
      return;
    }
    setBusy(true);
    try {
      const { data } = await api.get(`invoices/${invoiceId}/`);
      setInvoice(data);
      setError("");
    } catch (issue) {
      setError(getApiMessage(issue));
    } finally {
      setBusy(false);
    }
  }, [invoiceId]);
  useEffect(() => { load(); }, [load]);

  async function pdfAction(action) {
    setWorking(true);
    try {
      if (action === "download") {
        const saved = await saveInvoicePdf(invoice);
        if (saved) Alert.alert("PDF saved", "The invoice PDF is saved to your selected folder.");
        else Alert.alert("Save cancelled", "Choose a folder to save the PDF.");
      } else if (action === "share") await shareInvoicePdf(invoice);
      else await printInvoicePdf(invoice);
    } catch (issue) {
      Alert.alert("PDF action failed", getApiMessage(issue));
    } finally {
      setWorking(false);
    }
  }

  function remove() {
    confirmAction("Delete invoice?", `Invoice ${invoice.invoice_number} will be permanently removed.`, async () => {
      try {
        await api.delete(`invoices/${invoice.id}/`);
        navigation.goBack();
      } catch (issue) {
        Alert.alert("Unable to delete invoice", getApiMessage(issue));
      }
    });
  }

  if (busy) return <Page><Loading label="Loading invoice…" /></Page>;
  if (!invoice) return (
    <Page>
      <Header title="Invoice" right={<Pressable accessibilityRole="button" style={styles.addButton} onPress={() => navigation.goBack()}><Text style={styles.addText}>Back</Text></Pressable>} />
      <Empty title="Invoice unavailable" subtitle={error || "This invoice could not be loaded."} />
      {!!invoiceId && <Button title="Retry" variant="secondary" onPress={load} />}
    </Page>
  );
  const interstate = Number(invoice.igst_total) > 0;
  const taxable = Number(invoice.taxable_total || 0);
  const cgstRate = taxable ? Number(invoice.cgst_total || 0) * 100 / taxable : 0;
  const sgstRate = taxable ? Number(invoice.sgst_total || 0) * 100 / taxable : 0;
  const igstRate = taxable ? Number(invoice.igst_total || 0) * 100 / taxable : 0;
  const gstRate = cgstRate + sgstRate + igstRate;
  const formatRate = (value) => Number(value.toFixed(2)).toString();

  return (
    <Page>
      <Header title="Invoice details" subtitle={invoice.invoice_number} right={<Pressable accessibilityRole="button" style={styles.addButton} onPress={() => navigation.goBack()}><Text style={styles.addText}>Back</Text></Pressable>} />
      <Card style={styles.summary}>
        <Text style={styles.invoiceName}>{invoice.customer_name || "Unnamed customer"}</Text>
        <Text style={styles.detail}>{invoice.customer_address || "Customer address not set"}</Text>
        <Text style={styles.detail}>{invoice.invoice_date}{invoice.due_date ? ` · Due ${invoice.due_date}` : ""}</Text>
        <Text style={styles.detail}>Place of supply: {invoice.place_of_supply || invoice.customer_state || "Not set"}</Text>
        <Text style={styles.status}>ISSUED · The backend does not currently expose payment status.</Text>
      </Card>
      <Text style={styles.section}>Products</Text>
      {(invoice.lines || []).map((line, index) => (
        <Card key={line.id || index} style={styles.lineCard}>
          <View style={styles.invoiceTop}><Text style={styles.lineName}>{line.description}</Text><Text style={styles.amount}>{money(line.total)}</Text></View>
          <Text style={styles.detail}>HSN {line.hsn_code} · {line.quantity} {line.unit} × {money(line.rate)}</Text>
          <Text style={styles.detail}>GST {line.gst_rate}% · Taxable {money(line.taxable_value)}</Text>
          <Text style={styles.detail}>{interstate ? `IGST ${money(line.igst)}` : `CGST ${money(line.cgst)} · SGST ${money(line.sgst)}`}</Text>
        </Card>
      ))}
      <Card style={styles.totals}>
        <Total label="Taxable amount" value={invoice.taxable_total} />
        {interstate ? <>
          <Total label="CGST (0%)" value={0} />
          <Total label="SGST (0%)" value={0} />
          <Total label={`IGST (${formatRate(igstRate)}%)`} value={invoice.igst_total} />
        </> : <>
          <Total label={`CGST (${formatRate(cgstRate)}%)`} value={invoice.cgst_total} />
          <Total label={`SGST (${formatRate(sgstRate)}%)`} value={invoice.sgst_total} />
          <Total label="IGST (0%)" value={0} />
        </>}
        <Total label={`Total GST (${formatRate(gstRate)}%)`} value={Number(invoice.cgst_total) + Number(invoice.sgst_total) + Number(invoice.igst_total)} />
        <View style={styles.totalDivider} />
        <Total label="Grand total" value={invoice.grand_total} strong />
        {!!invoice.amount_in_words && <Text style={styles.words}>{invoice.amount_in_words}</Text>}
      </Card>
      {!!invoice.notes && <Card><Text style={styles.detail}>Notes</Text><Text style={styles.note}>{invoice.notes}</Text></Card>}
      <Button title="Edit invoice" onPress={() => navigation.navigate("InvoiceForm", { invoice })} />
      <View style={styles.pdfActions}>
        <Button title={working ? "Working…" : "Download PDF"} variant="secondary" disabled={working} onPress={() => pdfAction("download")} style={styles.flex} />
        <Button title="Share PDF" variant="secondary" disabled={working} onPress={() => pdfAction("share")} style={styles.flex} />
      </View>
      <Button title="Preview / Print PDF" variant="secondary" disabled={working} onPress={() => pdfAction("print")} />
      <Button title="Delete invoice" variant="danger" onPress={remove} style={{ marginTop: 4 }} />
    </Page>
  );
}

export function InvoiceFormScreen({ navigation, route }) {
  const invoice = route.params?.invoice;
  const { id, invoice_number } = invoice || {};
  const [customers, setCustomers] = useState([]);
  const [products, setProducts] = useState([]);
  const [company, setCompany] = useState(null);
  const [busy, setBusy] = useState(true);
  const [saving, setSaving] = useState(false);
  const [productPicker, setProductPicker] = useState(null);
  const [showDueDatePicker, setShowDueDatePicker] = useState(false);
  const [pickerMonth, setPickerMonth] = useState(() => dateFromValue(localDate()));
  const [form, setForm] = useState(() => invoice ? {
    customer: String(invoice.customer),
    invoice_date: invoice.invoice_date,
    due_date: invoice.due_date || "",
    vehicle_number: invoice.vehicle_number || "",
    mobile_number: invoice.mobile_number || "",
    notes: invoice.notes || "",
    items: (invoice.lines || []).map((line) => ({
      product: String(line.product_id),
      quantity: String(line.quantity),
      rate: String(line.rate),
      gst_rate: String(line.gst_rate),
      cgst_rate: line.cgst_rate != null ? String(line.cgst_rate) : "",
      sgst_rate: line.sgst_rate != null ? String(line.sgst_rate) : "",
      igst_rate: line.igst_rate != null ? String(line.igst_rate) : "",
    })),
  } : {
    customer: "",
    invoice_date: localDate(),
    due_date: "",
    vehicle_number: "",
    mobile_number: "",
    notes: "",
    items: [{ product: "", quantity: "1", rate: "", gst_rate: "", cgst_rate: "", sgst_rate: "", igst_rate: "" }],
  });
  const [error, setError] = useState("");

  useEffect(() => {
    (async () => {
      setBusy(true);
      try {
        const [customerRows, productRows, settings] = await Promise.all([
          fetchAll("customers/"),
          fetchAll("products/", { active: "true" }),
          api.get("settings/"),
        ]);
        setCustomers(customerRows);
        setProducts(productRows);
        setCompany(settings.data);
      } catch (issue) {
        setError(getApiMessage(issue));
      } finally {
        setBusy(false);
      }
    })();
  }, []);

  const pickerType = productPicker?.type;
  const pickerItems = pickerType === "customer" ? customers : pickerType === "product" ? products : [];
  const customer = customers.find((item) => String(item.id) === form.customer);
  const interstate = Boolean(company && customer && isInterstate(company, customer));
  const lines = form.items.map((line) => {
    const product = products.find((item) => String(item.id) === line.product);
    return { ...line, gst_rate: itemGstRate(line, product) };
  });
  const totals = calculateLines(lines, interstate);
  const cgstRate = totals.taxable ? totals.cgst * 100 / totals.taxable : 0;
  const sgstRate = totals.taxable ? totals.sgst * 100 / totals.taxable : 0;
  const igstRate = totals.taxable ? totals.igst * 100 / totals.taxable : 0;
  const gstRate = cgstRate + sgstRate + igstRate;
  const formatRate = (value) => Number(value.toFixed(2)).toString();

  function updateItem(index, key, value) {
    setForm((current) => ({ ...current, items: current.items.map((line, i) => i === index ? { ...line, [key]: value } : line) }));
  }

  function chooseProduct(index, product) {
    updateItem(index, "product", String(product.id));
    updateItem(index, "rate", String(product.default_price));
    updateItem(index, "gst_rate", String(product.gst_rate));
    setProductPicker(null);
  }

  function setDueDate(date) {
    setForm((current) => ({ ...current, due_date: localDate(date) }));
  }

  function openDueDatePicker() {
    const date = dateFromValue(form.due_date || localDate());
    setPickerMonth(new Date(date.getFullYear(), date.getMonth(), 1));
    setShowDueDatePicker(true);
  }

  async function submit() {
    if (!form.customer) return Alert.alert("Customer required", "Select the customer for this invoice.");
    if (!isValidDateValue(form.invoice_date)) return Alert.alert("Invoice date required", "Enter a valid date as YYYY-MM-DD.");
    if (form.due_date && !isValidDateValue(form.due_date)) return Alert.alert("Invalid due date", "Choose a valid due date.");
    if (!form.items.length || form.items.some((line) => !line.product || !Number.isFinite(Number(line.quantity)) || Number(line.quantity) <= 0)) {
      return Alert.alert("Check invoice lines", "Choose a product and enter a quantity greater than zero for every line.");
    }
    if (form.items.some((line) => line.rate !== "" && (!Number.isFinite(Number(line.rate)) || Number(line.rate) < 0))) {
      return Alert.alert("Invalid rate", "Enter a valid rate of zero or more for every product.");
    }
    if (form.items.some((line) => {
      const rates = [line.cgst_rate, line.sgst_rate, line.igst_rate].filter((rate) => rate !== "" && rate != null);
      const gstRates = rates.length
        ? rates.map(Number)
        : [Number(line.gst_rate === "" ? products.find((item) => String(item.id) === line.product)?.gst_rate : line.gst_rate)];
      return gstRates.some((rate) => !Number.isFinite(rate) || rate < 0 || rate > 100)
        || gstRates.reduce((total, rate) => total + rate, 0) > 100;
    })) {
      return Alert.alert("Invalid GST", "Each GST percentage must be from 0% to 100%.");
    }
    setSaving(true);
    setError("");
    const payload = {
      customer: Number(form.customer),
      invoice_date: form.invoice_date,
      due_date: form.due_date || null,
      vehicle_number: form.vehicle_number,
      mobile_number: form.mobile_number,
      notes: form.notes,
      items: form.items.map((line) => {
        const product = products.find((item) => String(item.id) === line.product);
        return {
          product: Number(line.product),
          quantity: Number(line.quantity),
          ...(line.rate !== "" ? { rate: Number(line.rate) } : {}),
          gst_rate: Number(line.gst_rate === "" ? product.gst_rate : line.gst_rate),
          cgst_rate: line.cgst_rate === "" ? null : Number(line.cgst_rate),
          sgst_rate: line.sgst_rate === "" ? null : Number(line.sgst_rate),
          igst_rate: line.igst_rate === "" ? null : Number(line.igst_rate),
        };
      }),
    };
    try {
      const result = id ? await api.patch(`invoices/${id}/`, payload) : await api.post("invoices/", payload);
      navigation.replace("InvoiceDetails", { invoiceId: result.data.id });
    } catch (issue) {
      setError(getApiMessage(issue));
      Alert.alert("Unable to save invoice", getApiMessage(issue));
    } finally {
      setSaving(false);
    }
  }

  if (busy) return <Page><Loading label="Preparing invoice form…" /></Page>;
  if (error && !customers.length && !products.length) return <Page><Header title="Create invoice" /><Empty title="Invoice form unavailable" subtitle={error} /></Page>;

  return (
    <Page>
      <Header title={id ? "Edit invoice" : "New invoice"} subtitle={invoice_number || "Create a tax invoice"} right={<Pressable accessibilityRole="button" style={styles.addButton} onPress={() => navigation.goBack()}><Text style={styles.addText}>Back</Text></Pressable>} />
      {!!error && <Text style={styles.error}>{error}</Text>}
      <Card style={styles.formCard}>
        <Text style={styles.section}>Customer & dates</Text>
        <Text style={styles.formLabel}>CUSTOMER *</Text>
        <ChoiceButton label={customer ? `${customer.name || "Unnamed customer"} · ${customer.state || "State not set"} · PIN ${customer.pincode || "not set"}` : "Choose customer"} onPress={() => setProductPicker({ type: "customer" })} />
        <Input label="Invoice date (YYYY-MM-DD)" value={form.invoice_date} onChangeText={(invoice_date) => setForm((current) => ({ ...current, invoice_date }))} autoCapitalize="none" />
        <Text style={styles.formLabel}>DUE DATE</Text>
        <Pressable accessibilityRole="button" accessibilityLabel={form.due_date || "Select due date"} onPress={openDueDatePicker} style={styles.choice}>
          <Text style={[styles.choiceText, !form.due_date && styles.choicePlaceholder]}>{form.due_date || "Select due date (optional)"}</Text>
          <Text style={styles.chevron}>⌄</Text>
        </Pressable>
        <Input label="Vehicle number" value={form.vehicle_number} onChangeText={(vehicle_number) => setForm((current) => ({ ...current, vehicle_number }))} />
        <Input label="Mobile number" value={form.mobile_number || customer?.mobile} onChangeText={(mobile_number) => setForm((current) => ({ ...current, mobile_number }))} keyboardType="phone-pad" />
        <Text style={styles.supply}>{customer ? `Place of supply: ${customer.state} · ${interstate ? "IGST" : "CGST + SGST"}` : "GST type follows supplier and customer state."}</Text>
      </Card>
      <View style={styles.sectionHeader}><Text style={styles.section}>Invoice products</Text><Pressable onPress={() => setForm((current) => ({ ...current, items: [...current.items, { product: "", quantity: "1", rate: "", gst_rate: "", cgst_rate: "", sgst_rate: "", igst_rate: "" }] }))}><Text style={styles.addLine}>＋ Add line</Text></Pressable></View>
      {form.items.map((line, index) => {
        const product = products.find((item) => String(item.id) === line.product);
        const gstRate = itemGstRate(line, product);
        return <Card key={index} style={styles.lineForm}>
          <View style={styles.sectionHeader}><Text style={styles.lineTitle}>Product {index + 1}</Text>{form.items.length > 1 && <Pressable onPress={() => setForm((current) => ({ ...current, items: current.items.filter((_, i) => i !== index) }))}><Text style={styles.removeLine}>Remove</Text></Pressable>}</View>
          <ChoiceButton label={product ? `${product.name} · HSN ${product.hsn_code}` : "Choose product"} onPress={() => setProductPicker({ type: "product", index })} />
          <View style={styles.inlineInputs}>
            <Input label="Quantity" keyboardType="decimal-pad" value={line.quantity} onChangeText={(value) => updateItem(index, "quantity", value)} style={styles.smallInput} />
            <Input label="Rate (INR)" keyboardType="decimal-pad" value={line.rate} onChangeText={(value) => updateItem(index, "rate", value)} style={styles.smallInput} />
            <Input label="CGST %" keyboardType="decimal-pad" value={line.cgst_rate} onChangeText={(value) => updateItem(index, "cgst_rate", value)} style={styles.smallInput} />
            <Input label="SGST %" keyboardType="decimal-pad" value={line.sgst_rate} onChangeText={(value) => updateItem(index, "sgst_rate", value)} style={styles.smallInput} />
            <Input label="IGST %" keyboardType="decimal-pad" value={line.igst_rate} onChangeText={(value) => updateItem(index, "igst_rate", value)} style={styles.smallInput} />
          </View>
          <View style={styles.taxable}><Text style={styles.taxableLabel}>Taxable amount</Text><Text style={styles.taxableValue}>{money(Number(line.quantity || 0) * Number(line.rate || 0))}</Text><Text style={styles.taxableLabel}>GST at {gstRate}%</Text></View>
        </Card>;
      })}
      <Input label="Invoice notes" value={form.notes} onChangeText={(notes) => setForm((current) => ({ ...current, notes }))} multiline />
      <Card style={styles.totals}>
        <Total label="Taxable value" value={totals.taxable} />
        <Total label={`CGST (${formatRate(cgstRate)}%)`} value={totals.cgst} />
        <Total label={`SGST (${formatRate(sgstRate)}%)`} value={totals.sgst} />
        <Total label={`IGST (${formatRate(igstRate)}%)`} value={totals.igst} />
        <Total label={`Total GST (${formatRate(gstRate)}%)`} value={totals.cgst + totals.sgst + totals.igst} />
        <View style={styles.totalDivider} />
        <Total label="Grand total" value={totals.grand} strong />
      </Card>
      <Button title={saving ? "Saving invoice…" : id ? "Save changes" : "Create invoice"} onPress={submit} loading={saving} />
      <Button title="Cancel" variant="secondary" onPress={() => navigation.goBack()} />
      <FormModal visible={Boolean(productPicker)} title={pickerType === "customer" ? "Choose customer" : "Choose product"} onClose={() => setProductPicker(null)}>
        {pickerItems.map((item) => (
          <Pressable key={item.id} onPress={() => {
            if (pickerType === "customer") {
              setForm((current) => ({ ...current, customer: String(item.id) }));
              setProductPicker(null);
            } else if (pickerType === "product") {
              chooseProduct(productPicker.index, item);
            }
          }} style={styles.pickerRow}>
            <Text style={styles.pickerTitle}>{item.name || (pickerType === "customer" ? "Unnamed customer" : "Unnamed product")}</Text>
            <Text style={styles.pickerMeta}>{pickerType === "customer" ? `${item.state || "State unset"} · PIN ${item.pincode || "—"}` : `HSN ${item.hsn_code} · ${money(item.default_price)} · GST ${item.gst_rate}%`}</Text>
          </Pressable>
        ))}
        {pickerType && !pickerItems.length && <Empty title="No records available" subtitle="Add customers and active products before creating an invoice." />}
      </FormModal>
      {showDueDatePicker && (
        <FormModal visible title="Select due date" onClose={() => setShowDueDatePicker(false)}>
          <View style={styles.calendarHeader}>
            <Pressable accessibilityRole="button" accessibilityLabel="Previous month" onPress={() => setPickerMonth((date) => new Date(date.getFullYear(), date.getMonth() - 1, 1))}><Text style={styles.calendarArrow}>‹</Text></Pressable>
            <Text style={styles.calendarTitle}>{pickerMonth.toLocaleDateString("en", { month: "long", year: "numeric" })}</Text>
            <Pressable accessibilityRole="button" accessibilityLabel="Next month" onPress={() => setPickerMonth((date) => new Date(date.getFullYear(), date.getMonth() + 1, 1))}><Text style={styles.calendarArrow}>›</Text></Pressable>
          </View>
          <View style={styles.calendarGrid}>
            {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((day) => <Text key={day} style={styles.calendarWeekday}>{day}</Text>)}
            {calendarDays(pickerMonth).map((day, index) => {
              const date = day && new Date(pickerMonth.getFullYear(), pickerMonth.getMonth(), day);
              const selected = date && localDate(date) === form.due_date;
              return day ? (
                <Pressable key={day} accessibilityRole="button" accessibilityLabel={localDate(date)} onPress={() => {
                  setDueDate(date);
                  setShowDueDatePicker(false);
                }} style={[styles.calendarCell, selected && styles.calendarSelected]}>
                  <Text style={[styles.calendarDay, selected && styles.calendarSelectedText]}>{day}</Text>
                </Pressable>
              ) : <View key={`blank-${index}`} style={styles.calendarCell} />;
            })}
          </View>
          <Button title="Clear due date" variant="secondary" disabled={!form.due_date} onPress={() => {
            setForm((current) => ({ ...current, due_date: "" }));
            setShowDueDatePicker(false);
          }} />
        </FormModal>
      )}
    </Page>
  );
}

function ChoiceButton({ label, onPress }) {
  return <Pressable onPress={onPress} style={styles.choice}><Text style={styles.choiceText}>{label}</Text><Text style={styles.chevron}>⌄</Text></Pressable>;
}

function Total({ label, value, strong }) {
  return <View style={styles.totalRow}><Text style={[styles.totalLabel, strong && styles.totalStrong]}>{label}</Text><Text style={[styles.totalValue, strong && styles.totalStrong]}>{money(value)}</Text></View>;
}

const styles = StyleSheet.create({
  addButton: { borderRadius: 11, backgroundColor: colors.navy, paddingHorizontal: 12, paddingVertical: 10 },
  addText: { color: colors.white, fontWeight: "800", fontSize: 13 },
  filters: { flexDirection: "row", gap: 10 },
  dateInput: { fontSize: 12, paddingHorizontal: 9 },
  invoice: { gap: 6 },
  invoiceTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 },
  number: { color: colors.navy, fontWeight: "800", fontSize: 14, flex: 1 },
  amount: { color: colors.ink, fontWeight: "800", fontSize: 14 },
  customer: { color: colors.ink, fontSize: 14 },
  bottomRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 8, marginTop: 3 },
  date: { color: colors.muted, fontSize: 11, flex: 1 },
  badge: { backgroundColor: colors.tealSoft, borderRadius: 6, paddingHorizontal: 7, paddingVertical: 4 },
  badgeText: { color: colors.teal, fontSize: 9, fontWeight: "900", letterSpacing: 0.6 },
  error: { color: colors.red, fontSize: 13 },
  summary: { gap: 8 },
  invoiceName: { color: colors.ink, fontWeight: "800", fontSize: 17 },
  detail: { color: colors.muted, fontSize: 12, lineHeight: 18 },
  status: { color: colors.teal, backgroundColor: colors.tealSoft, overflow: "hidden", borderRadius: 7, paddingHorizontal: 9, paddingVertical: 7, fontSize: 10, fontWeight: "800", marginTop: 4 },
  section: { color: colors.ink, fontWeight: "800", fontSize: 16 },
  sectionHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 3 },
  lineCard: { gap: 6 },
  lineName: { flex: 1, color: colors.ink, fontWeight: "800", fontSize: 14 },
  totals: { gap: 10 },
  totalRow: { flexDirection: "row", justifyContent: "space-between" },
  totalLabel: { color: colors.muted, fontSize: 13 },
  totalValue: { color: colors.ink, fontSize: 13, fontWeight: "700" },
  totalStrong: { color: colors.navy, fontWeight: "900", fontSize: 16 },
  totalDivider: { height: 1, backgroundColor: colors.line, marginVertical: 3 },
  words: { color: colors.muted, fontSize: 11, lineHeight: 17, marginTop: 4 },
  note: { color: colors.ink, fontSize: 14 },
  pdfActions: { flexDirection: "row", gap: 9 },
  flex: { flex: 1 },
  formCard: { gap: 10 },
  formLabel: { color: colors.muted, fontSize: 11, fontWeight: "800", letterSpacing: 0.6, marginTop: 4 },
  supply: { color: colors.teal, backgroundColor: colors.tealSoft, padding: 10, borderRadius: 9, fontSize: 12 },
  addLine: { color: colors.teal, fontWeight: "800", fontSize: 13, padding: 5 },
  lineForm: { gap: 4 },
  lineTitle: { color: colors.ink, fontWeight: "800", fontSize: 14 },
  removeLine: { color: colors.red, fontWeight: "700", fontSize: 12, padding: 5 },
  inlineInputs: { flexDirection: "row", gap: 8, marginTop: 4 },
  smallInput: { paddingHorizontal: 8, fontSize: 13 },
  taxable: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", columnGap: 7, rowGap: 4, paddingTop: 4 },
  taxableLabel: { color: colors.muted, fontSize: 11 },
  taxableValue: { color: colors.ink, fontWeight: "800", fontSize: 12, marginRight: "auto" },
  choice: { minHeight: 48, backgroundColor: colors.white, borderWidth: 1, borderColor: colors.line, borderRadius: 11, paddingHorizontal: 12, flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 8 },
  choiceText: { color: colors.ink, fontSize: 14, flex: 1 },
  choicePlaceholder: { color: "#9aa8b5" },
  chevron: { color: colors.muted, fontSize: 20, marginLeft: 10 },
  calendarHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 14 },
  calendarArrow: { color: colors.navy, fontSize: 30, paddingHorizontal: 14 },
  calendarTitle: { color: colors.ink, fontSize: 16, fontWeight: "800" },
  calendarGrid: { flexDirection: "row", flexWrap: "wrap", marginBottom: 18 },
  calendarWeekday: { width: "14.285%", textAlign: "center", color: colors.muted, fontSize: 11, fontWeight: "700", paddingVertical: 8 },
  calendarCell: { width: "14.285%", aspectRatio: 1, alignItems: "center", justifyContent: "center" },
  calendarSelected: { backgroundColor: colors.navy, borderRadius: 24 },
  calendarDay: { color: colors.ink, fontSize: 14 },
  calendarSelectedText: { color: colors.white, fontWeight: "800" },
  pickerRow: { paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: colors.line },
  pickerTitle: { color: colors.ink, fontSize: 15, fontWeight: "700" },
  pickerMeta: { color: colors.muted, fontSize: 12, marginTop: 4 },
});
