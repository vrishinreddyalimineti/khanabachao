from __future__ import annotations

from typing import Optional
from pydantic import BaseModel, Field, field_validator


class LoginRequest(BaseModel):
    email: str
    password: str


class RegisterRequest(BaseModel):
    email: str
    password: str = Field(min_length=6)
    full_name: str = Field(min_length=2)
    store_name: str = Field(min_length=2)
    store_type: str = "Kirana / Grocery"
    city: str = ""
    preferred_language: str = "en"
    default_budget: float = Field(default=2000, ge=0)
    default_lead_time_days: int = Field(default=2, ge=0)
    review_period_days: int = Field(default=7, ge=1)


class StoreUpdateRequest(BaseModel):
    name: Optional[str] = None
    store_type: Optional[str] = None
    city: Optional[str] = None
    preferred_language: Optional[str] = None
    default_budget: Optional[float] = Field(default=None, ge=0)
    default_lead_time_days: Optional[int] = Field(default=None, ge=0)
    review_period_days: Optional[int] = Field(default=None, ge=1)
    alert_email: Optional[str] = None
    alert_phone: Optional[str] = None
    alert_expiry_days: Optional[int] = Field(default=None, ge=1, le=60)
    alert_low_stock_threshold: Optional[float] = Field(default=None, ge=0)
    email_alerts_enabled: Optional[bool] = None
    sms_alerts_enabled: Optional[bool] = None


class DailySalesEntry(BaseModel):
    date: str
    units_sold: Optional[float] = None

    @field_validator("units_sold")
    @classmethod
    def non_negative(cls, v):
        if v is not None and v < 0:
            raise ValueError("Units sold cannot be negative")
        return v


class ProductCreate(BaseModel):
    name: str
    category: str
    batch_number: str
    stock_qty: float
    unit: str = "pieces"
    original_price: float
    cost_price: Optional[float] = None
    discount_percent: float = Field(default=0, ge=0, le=100)
    manufacturing_date: Optional[str] = None
    sale_cutoff_at: str
    sales_history_7d: list[DailySalesEntry] = Field(default_factory=list)
    sku: Optional[str] = None
    barcode: Optional[str] = ""
    brand: Optional[str] = ""
    package_size: Optional[str] = ""
    image_url: Optional[str] = ""
    supplier: Optional[str] = ""
    supplier_id: Optional[str] = None
    min_stock_level: float = Field(default=5, ge=0)
    safety_stock: float = Field(default=3, ge=0)
    lead_time_days: int = Field(default=2, ge=0)
    storage_capacity: Optional[float] = None
    is_essential: bool = False
    expected_daily_demand: Optional[float] = None
    storage_location: Optional[str] = ""
    weight_kg: float = 0.5
    auto_discount_enabled: bool = True

    @field_validator("name", "category", "batch_number", "unit", "sale_cutoff_at")
    @classmethod
    def must_not_be_blank(cls, v: str) -> str:
        if not v or not str(v).strip():
            raise ValueError("This field is required")
        return str(v).strip()

    @field_validator("stock_qty")
    @classmethod
    def qty_non_negative(cls, v: float) -> float:
        if v < 0:
            raise ValueError("Quantity in stock cannot be negative")
        return v

    @field_validator("original_price")
    @classmethod
    def price_positive(cls, v: float) -> float:
        if v <= 0:
            raise ValueError("Price per unit must be greater than ₹0")
        return v


class ProductUpdate(BaseModel):
    name: Optional[str] = None
    category: Optional[str] = None
    batch_number: Optional[str] = None
    stock_qty: Optional[float] = Field(default=None, ge=0)
    unit: Optional[str] = None
    original_price: Optional[float] = Field(default=None, gt=0)
    cost_price: Optional[float] = Field(default=None, ge=0)
    manufacturing_date: Optional[str] = None
    sale_cutoff_at: Optional[str] = None
    sales_history_7d: Optional[list[DailySalesEntry]] = None
    barcode: Optional[str] = None
    brand: Optional[str] = None
    package_size: Optional[str] = None
    image_url: Optional[str] = None
    supplier: Optional[str] = None
    min_stock_level: Optional[float] = Field(default=None, ge=0)
    safety_stock: Optional[float] = Field(default=None, ge=0)
    lead_time_days: Optional[int] = Field(default=None, ge=0)
    is_essential: Optional[bool] = None
    expected_daily_demand: Optional[float] = Field(default=None, ge=0)
    storage_location: Optional[str] = None
    weight_kg: Optional[float] = Field(default=None, gt=0)
    auto_discount_enabled: Optional[bool] = None
    discount_percent: Optional[float] = Field(default=None, ge=0, le=100)
    is_archived: Optional[bool] = None


class AddStockRequest(BaseModel):
    quantity: float = Field(gt=0)
    reason: str = "Stock replenishment"


class SalesHistoryUpdate(BaseModel):
    sales_history_7d: list[DailySalesEntry]


class DiscountRequest(BaseModel):
    discount_percent: float = Field(default=50, ge=0, le=100)
    reason: str = "Manager markdown"


class SaleCreate(BaseModel):
    product_id: str
    quantity_sold: float = Field(gt=0)
    sold_at: Optional[str] = None


class CustomerRequestCreate(BaseModel):
    product_id: Optional[str] = None
    product_name: str = Field(min_length=1)
    requested_qty: float = Field(gt=0)
    fulfilled_qty: float = Field(default=0, ge=0)
    estimated_unit_price: float = Field(default=0, ge=0)
    reason: str = "Out of stock"


class SupplierCreate(BaseModel):
    name: str = Field(min_length=2)
    contact_number: str = ""
    address: str = ""
    lead_time_days: int = Field(default=2, ge=0)
    min_order_qty: float = Field(default=1, ge=0)
    delivery_charge: float = Field(default=0, ge=0)
    is_available: bool = True


class BudgetSetRequest(BaseModel):
    allocated_amount: float = Field(ge=0)
    period_type: str = "weekly"


class PurchasePlanRequest(BaseModel):
    available_budget: float = Field(ge=0)


class PurchaseOrderItemInput(BaseModel):
    product_id: str
    product_name: str
    batch_number: str = ""
    recommended_qty: float = 0
    ordered_qty: float = Field(gt=0)
    unit_cost: float = Field(ge=0)
    reason: str = ""


class PurchaseOrderCreate(BaseModel):
    supplier_name: str = "General Supplier"
    budget_allocated: float = Field(ge=0)
    items: list[PurchaseOrderItemInput] = Field(min_length=1)
    notes: str = ""
    approve_immediately: bool = True


class ReceivePOItemRequest(BaseModel):
    item_id: str
    quantity_received: float = Field(gt=0)


class VerificationCreate(BaseModel):
    product_id: str
    physical_qty: float = Field(ge=0)
    reason: str = "Counting error"


class WasteRecordCreate(BaseModel):
    product_id: str
    quantity: float = Field(gt=0)
    reason: str = "Expiry"


class ImportCSVRequest(BaseModel):
    dataset_type: str  # inventory | sales | suppliers | requests
    file_name: str
    rows: list[dict]
    mode: str = "append"  # append | update


class RescuePlanCreate(BaseModel):
    product_id: str
    plan_type: str
    discount_percent: float = Field(default=0, ge=0, le=90)
    target_qty: Optional[float] = None
    partner_name: str = ""
    notes: str = ""


class DonateRequest(BaseModel):
    partner_name: str = "FreshBridge Community Food Bank"
    quantity: Optional[float] = None


class AssistantQueryRequest(BaseModel):
    question: str


class VoiceCommandRequest(BaseModel):
    transcript: str
    language: str = "en-IN"


class ScannerParseRequest(BaseModel):
    ocr_text: str = ""
    barcode: Optional[str] = None
    product_id: Optional[str] = None
    expiry_date_override: Optional[str] = None
    auto_apply_discount: bool = True


class WhatIfRequest(BaseModel):
    demand_change_percent: float = Field(default=0, ge=-80, le=200)
    discount_percent: float = Field(default=0, ge=0, le=80)
    extra_shelf_days: int = Field(default=0, ge=0, le=7)
    promo_boost: bool = False
    apply_discount_only_to_expiring: bool = True


class ConfirmDeleteSampleRequest(BaseModel):
    confirm: bool = False
