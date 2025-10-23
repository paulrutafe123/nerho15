/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
*/

import React, { useState, useEffect, useRef, useMemo, useContext, createContext } from 'react';
import ReactDOM from 'react-dom/client';
import { BUSINESS_INFO, formatCurrency, LOCALE_SETTINGS, updateBusinessInfo } from './business-config';

declare var feather: any;
declare var Chart: any;
declare var marked: any;


// --- HELPERS ---
const formatDate = (isoString) => new Date(isoString).toLocaleString();
const daysAgo = (days) => {
    const date = new Date();
    date.setDate(date.getDate() - days);
    return date.toISOString();
};
const formatNaira = (amount) => {
    if (typeof amount !== 'number') return `₦0.00`;
    return `₦${amount.toLocaleString('en-NG', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
};

/**
 * Calculates the commission rate based on the referrer type and product category.
 * @param referrerType - The type of referrer ('customer', 'agent', or 'none').
 * @param productCategory - The category of the product sold.
 * @returns The commission rate as a decimal (e.g., 0.02 for 2%).
 */
const getCommissionRate = (referrerType, productCategory = '') => {
    if (!referrerType || referrerType === 'none') {
        return 0;
    }

    // Customer referrals earn a flat 1% on all products.
    if (referrerType === 'customer') {
        return 0.01;
    }

    if (referrerType === 'agent') {
        // Normalize category for robust matching.
        const category = productCategory.toLowerCase();
        switch (category) {
            // 2% commission tier for high-value solar, security, and lighting products.
            case 'panels':
            case 'inverters':
            case 'batteries':
            case 'security': // Mapped from "CCTV"
            case 'lighting':
                return 0.02;

            // 1% commission tier for other specified categories.
            case 'electronics':
            case 'wires':
            case 'electricals':
            case 'plumbing':
                return 0.01;

            // Default to 0% for any other category (e.g., Accessories).
            default:
                return 0;
        }
    }

    return 0; // Default case if referrerType is unknown.
};

const exportToCsv = (filename, rows) => {
    if (!rows || !rows.length) {
        return;
    }
    const separator = ',';
    const keys = Object.keys(rows[0]);

    const processCell = (cell) => {
        if (cell === null || cell === undefined) return '';
        if (cell instanceof Date) return cell.toISOString();
        let result = String(cell);
        result = result.replace(/"/g, '""');
        if (result.search(/("|,|\n)/g) >= 0) {
            result = `"${result}"`;
        }
        return result;
    };

    const header = keys.map(processCell).join(separator);
    const body = rows.map(row => keys.map(key => processCell(row[key])).join(separator)).join('\n');
    const csvContent = `${header}\n${body}`;

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');

    // Fix: Cast navigator to 'any' to access the non-standard msSaveBlob property for IE support.
    if ((navigator as any).msSaveBlob) { // For IE 10+
        (navigator as any).msSaveBlob(blob, filename);
    } else {
        const url = URL.createObjectURL(blob);
        link.setAttribute('href', url);
        link.setAttribute('download', filename);
        link.style.visibility = 'hidden';
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(url);
    }
};

const parseCSV = (csvText) => {
    const lines = csvText.trim().split('\n');
    if (lines.length < 2) return [];
    const header = lines[0].split(',').map(h => h.trim());
    return lines.slice(1).map(line => {
        const values = line.split(',');
        const rowObject = {};
        header.forEach((key, index) => {
            rowObject[key] = values[index] ? values[index].trim() : '';
        });
        return rowObject;
    });
};


// --- MOCK DATA (used as fallback) ---
const initialInventory = [
    { id: 'SP-300', name: 'Solar Panel 300W', category: 'Panels', subcategory: 'Monocrystalline', quantity: 50, reorderLevel: 10, costPrice: 270000.00, sellingPrice: 375000.00, discount: 0, dateAdded: daysAgo(30), condition: 'New', notes: '' },
    { id: 'CCTV-PRO', name: 'CCTV Kit Pro', category: 'Security', subcategory: 'Kits', quantity: 8, reorderLevel: 5, costPrice: 525000.00, sellingPrice: 675750.00, discount: 5, dateAdded: daysAgo(45), condition: 'New', notes: '' },
    { id: 'LED-APL', name: 'LED Appliance', category: 'Lighting', subcategory: 'Bulbs', quantity: 120, reorderLevel: 30, costPrice: 45000.00, sellingPrice: 63750.00, discount: 0, dateAdded: daysAgo(20), condition: 'New', notes: '' },
    { id: 'INV-1.5KW', name: 'Inverter 1.5kW', category: 'Inverters', subcategory: 'Hybrid', quantity: 15, reorderLevel: 5, costPrice: 1425000.00, sellingPrice: 1800000.00, discount: 0, dateAdded: daysAgo(60), condition: 'Refurbished', notes: '' },
    { id: 'BATT-100AH', name: 'Battery 100Ah', category: 'Batteries', subcategory: 'Deep Cycle', quantity: 19, reorderLevel: 10, costPrice: 375000.00, sellingPrice: 480000.00, discount: 10, dateAdded: daysAgo(10), condition: 'New', notes: '' },
    { id: 'SR-20A', name: 'Solar Regulator 20A', category: 'Accessories', subcategory: 'Charge Controllers', quantity: 39, reorderLevel: 15, costPrice: 67500.00, sellingPrice: 97500.00, discount: 0, dateAdded: daysAgo(5), condition: 'New', notes: '' },
];

const initialSuppliers = [
    { id: 'SUP-001', name: 'SunPower Nigeria', contact: 'sales@sunpower.ng', phone: '+234 801 234 5678', category: 'Panels' },
    { id: 'SUP-002', name: 'SecureMax Ltd', contact: 'orders@securemax.ng', phone: '+234 802 345 6789', category: 'Security' },
    { id: 'SUP-003', name: 'BrightLife LED', contact: 'contact@brightlife.ng', phone: '+234 803 456 7890', category: 'Lighting' },
];

const initialStockInvoices = [
    { id: 'SI-2024-001', supplier: 'SunPower Nigeria', date: daysAgo(10), status: 'Received', total: 7500000.00, itemName: 'Solar Panel 300W', quantity: 28, quality: 'A-Grade' },
    { id: 'SI-2024-002', supplier: 'SecureMax Ltd', date: daysAgo(5), status: 'Shipped', total: 3750000.00, itemName: 'CCTV Kit Pro', quantity: 7, quality: 'A-Grade' },
    { id: 'SI-2024-003', supplier: 'BrightLife LED', date: daysAgo(2), status: 'Pending', total: 1800000.00, itemName: 'LED Appliance', quantity: 40, quality: 'Standard' },
];

const initialSalesReps = [
    { id: 'REP-001', name: 'Bisi Adebayo' },
    { id: 'REP-002', name: 'Chinedu Okoro' },
];

const initialReferralAgents = [
    { id: 'AGENT-001', name: 'Tayo Ojo', phone: '+234 808 123 4567', email: 'tayo.ojo@email.com' },
    { id: 'AGENT-002', name: 'Amina Bello', phone: '+234 809 987 6543', email: 'amina.bello@email.com' },
    { id: 'AGENT-003', name: 'Chinedu Okoro', phone: '+234 802 345 6789', email: 'c.okoro@nerho.com' }, // Also a sales rep
];

const initialSalesLog = [
    { id: 'SALE-001', customerId: 'CUS-001', itemId: 'SP-300', itemName: 'Solar Panel 300W', quantitySold: 1, costPrice: 270000.00, sellingPrice: 375000.00, discount: 0, saleDate: daysAgo(1), totalProfit: 105000.00, salesRepId: 'REP-001', referrerType: 'none', referrerId: null, referralCommission: 0 },
    { id: 'SALE-002', customerId: 'CUS-002', itemId: 'CCTV-PRO', itemName: 'CCTV Kit Pro', quantitySold: 1, costPrice: 525000.00, sellingPrice: 675750.00, discount: 5, saleDate: daysAgo(2), totalProfit: 116962.50, salesRepId: 'REP-002', referrerType: 'customer', referrerId: 'CUS-001', referralCommission: 6757.50 },
    { id: 'SALE-003', customerId: 'CUS-003', itemId: 'LED-APL', itemName: 'LED Appliance', quantitySold: 2, costPrice: 45000.00, sellingPrice: 63750.00, discount: 0, saleDate: daysAgo(5), totalProfit: 37500.00, salesRepId: 'REP-001', referrerType: 'agent', referrerId: 'AGENT-003', referralCommission: 2550.00 },
    { id: 'SALE-004', customerId: 'CUS-001', itemId: 'BATT-100AH', itemName: 'Battery 100Ah', quantitySold: 5, costPrice: 375000.00, sellingPrice: 480000.00, discount: 10, saleDate: daysAgo(8), totalProfit: 393750.00, salesRepId: 'REP-002', referrerType: 'none', referrerId: null, referralCommission: 0 },
];

const initialInvoices = [
    { id: 'INV-001', customerId: 'CUS-001', salesRepId: 'REP-001', issueDate: daysAgo(1), dueDate: new Date(new Date(daysAgo(1)).setDate(new Date(daysAgo(1)).getDate() + 30)).toISOString(), amount: 375000.00, status: 'Paid', items: [{ name: 'Solar Panel 300W', qty: 1, price: 375000.00, discount: 0 }] },
    { id: 'INV-002', customerId: 'CUS-002', salesRepId: 'REP-002', issueDate: daysAgo(2), dueDate: new Date(new Date(daysAgo(2)).setDate(new Date(daysAgo(2)).getDate() + 30)).toISOString(), amount: 641962.5, status: 'Paid', items: [{ name: 'CCTV Kit Pro', qty: 1, price: 675750.00, discount: 5 }] },
    { id: 'INV-003', customerId: 'CUS-003', salesRepId: 'REP-001', issueDate: daysAgo(5), dueDate: new Date(new Date(daysAgo(5)).setDate(new Date(daysAgo(5)).getDate() + 30)).toISOString(), amount: 127500.00, status: 'Sent', items: [{ name: 'LED Appliance', qty: 2, price: 63750.00, discount: 0 }] },
    { id: 'INV-004', customerId: 'CUS-001', salesRepId: 'REP-002', issueDate: daysAgo(8), dueDate: new Date(new Date(daysAgo(8)).setDate(new Date(daysAgo(8)).getDate() + 30)).toISOString(), amount: 2160000, status: 'Draft', items: [{ name: 'Battery 100Ah', qty: 5, price: 480000.00, discount: 10 }] },
];

const initialReturns = [
    { id: 'RET-001', saleId: 'SALE-003', itemId: 'LED-APL', itemName: 'LED Appliance', quantityReturned: 1, reason: 'Defective', returnDate: daysAgo(3), actionTaken: 'Discarded', qualityReturned: 'Damaged' },
    { id: 'RET-002', saleId: 'SALE-004', itemId: 'BATT-100AH', itemName: 'Battery 100Ah', quantityReturned: 1, reason: 'Customer changed mind', returnDate: daysAgo(1), actionTaken: 'Pending', qualityReturned: 'Like New' },
];

const initialProductLedger = [
    // Solar Panel 300W
    { id: 'PL-001', productId: 'SP-300', date: daysAgo(30), eventType: 'Purchase', quantityChange: 51, quantityBefore: 0, quantityAfter: 51, notes: 'Initial stock from SI-2024-001. Quality: A-Grade' },
    { id: 'PL-002', productId: 'SP-300', date: daysAgo(1), eventType: 'Sale', quantityChange: -1, quantityBefore: 51, quantityAfter: 50, notes: 'Sale #SALE-001 to Adaobi Nwosu' },
    // CCTV Kit Pro
    { id: 'PL-003', productId: 'CCTV-PRO', date: daysAgo(45), eventType: 'Purchase', quantityChange: 9, quantityBefore: 0, quantityAfter: 9, notes: 'Initial stock. Quality: A-Grade' },
    { id: 'PL-004', productId: 'CCTV-PRO', date: daysAgo(2), eventType: 'Sale', quantityChange: -1, quantityBefore: 9, quantityAfter: 8, notes: 'Sale #SALE-002 to Emeka Adekunle' },
    // LED Appliance
    { id: 'PL-005', productId: 'LED-APL', date: daysAgo(20), eventType: 'Purchase', quantityChange: 123, quantityBefore: 0, quantityAfter: 123, notes: 'Initial stock. Quality: Standard' },
    { id: 'PL-006', productId: 'LED-APL', date: daysAgo(5), eventType: 'Sale', quantityChange: -2, quantityBefore: 123, quantityAfter: 121, notes: 'Sale #SALE-003 to Funmilayo Bello' },
    { id: 'PL-007', productId: 'LED-APL', date: daysAgo(3), eventType: 'Return', quantityChange: -1, quantityBefore: 121, quantityAfter: 120, notes: 'Return #RET-001 from Funmilayo Bello, item discarded' },
    // Battery 100Ah
    { id: 'PL-008', productId: 'BATT-100AH', date: daysAgo(10), eventType: 'Purchase', quantityChange: 25, quantityBefore: 0, quantityAfter: 25, notes: 'Initial stock. Quality: A-Grade' },
    { id: 'PL-009', productId: 'BATT-100AH', date: daysAgo(8), eventType: 'Sale', quantityChange: -5, quantityBefore: 25, quantityAfter: 20, notes: 'Sale #SALE-004 to Adaobi Nwosu' },
    { id: 'PL-010', productId: 'BATT-100AH', date: daysAgo(1), eventType: 'Return', quantityChange: -1, quantityBefore: 20, quantityAfter: 19, notes: 'Return #RET-002 from Adaobi Nwosu, pending action' },
];

const initialCustomers = [
    { id: 'CUS-001', name: 'Adaobi Nwosu', email: 'ada.nwosu@example.com', phone: '+234 805 111 2222', address: '123 Adetokunbo Ademola Cres, Wuse 2, Abuja', dateAdded: daysAgo(30), type: 'Individual' },
    { id: 'CUS-002', name: 'Emeka Adekunle', email: 'emeka.a@example.com', phone: '+234 803 333 4444', address: '45 Allen Avenue, Ikeja, Lagos', dateAdded: daysAgo(15), type: 'Individual' },
    { id: 'CUS-003', name: 'Funmilayo Bello', email: 'funmi.bello@example.com', phone: '+234 802 555 6666', address: '78 Ring Road, Ibadan, Oyo State', dateAdded: daysAgo(5), type: 'Individual' },
    { id: 'CUS-004', name: 'BuildRight Construction', email: 'procurement@buildright.com.ng', phone: '+234 809 777 8888', address: '10 Industrial Layout, Port Harcourt, Rivers State', dateAdded: daysAgo(60), type: 'Corporate' },
];

const initialLeads = [
    { id: 'LEAD-001', name: 'Dr. Ifeoma Okoye', source: 'Referral', status: 'Qualified', assignedTo: 'Bisi Adebayo', lastContacted: daysAgo(3) },
    { id: 'LEAD-002', name: 'Mr. Tunde Bakare', source: 'Website', status: 'Contacted', assignedTo: 'Chinedu Okoro', lastContacted: daysAgo(1) },
    { id: 'LEAD-003', name: 'Lagos Island Estates', source: 'Cold Call', status: 'New Lead', assignedTo: 'Bisi Adebayo', lastContacted: null },
];

const initialTechnicians = [
    { id: 'TECH-001', name: 'Femi Adekunle', phone: '+234 901 111 2222', email: 'f.adekunle@nerho.com', specialization: 'Panels', status: 'Available' },
    { id: 'TECH-002', name: 'Ngozi Okafor', phone: '+234 902 333 4444', email: 'n.okafor@nerho.com', specialization: 'Security', status: 'On Job' },
    { id: 'TECH-003', name: 'Sani Bello', phone: '+234 903 555 6666', email: 's.bello@nerho.com', specialization: 'General Repair', status: 'Available' },
];

const initialServices = [
    { id: 'JOB-001', customerId: 'CUS-001', type: 'Installation', status: 'Job Completed', scheduledDate: daysAgo(15), assignedTo: 'TECH-001' },
    { id: 'JOB-002', customerId: 'CUS-004', type: 'Consultation', status: 'Job Scheduled', scheduledDate: new Date(Date.now() + 3 * 24 * 60 * 60 * 1000).toISOString(), assignedTo: null },
    { id: 'JOB-003', customerId: 'CUS-002', type: 'Repair', status: 'Job In Progress', scheduledDate: daysAgo(1), assignedTo: 'TECH-002' },
];

const initialCustomerLogs = [
    { id: 'LOG-001', customerId: 'CUS-001', repId: 'REP-001', date: daysAgo(2), type: 'Log', text: 'Called to confirm installation satisfaction. Customer is very happy with the solar panels.' },
    { id: 'LOG-002', customerId: 'CUS-001', repId: 'REP-001', date: daysAgo(1), type: 'Follow-up', text: 'Follow up in 6 months for maintenance check.' },
    { id: 'LOG-003', customerId: 'CUS-002', repId: 'REP-002', date: daysAgo(2), type: 'Log', text: 'Customer called with questions about CCTV remote access. Guided through app setup.' },
];

const mockUsers = [
    { id: 'user-001', username: 'admin', password: 'password123', name: 'Admin User', role: 'admin' },
    { id: 'user-002', username: 'bisi', password: 'password123', name: 'Bisi Adebayo', role: 'salesRep', salesRepId: 'REP-001' },
    { id: 'user-003', username: 'chinedu', password: 'password123', name: 'Chinedu Okoro', role: 'salesRep', salesRepId: 'REP-002' },
];

// --- CONTEXT ---
const NotificationContext = createContext(null);
const AuthContext = createContext(null);
const DataContext = createContext(null);

// --- HOOKS ---
const useFeather = () => {
    useEffect(() => {
        feather.replace();
    }, []);
};

const useClock = () => {
    const [time, setTime] = useState(new Date());
    useEffect(() => {
        const timerId = setInterval(() => setTime(new Date()), 1000);
        return () => clearInterval(timerId);
    }, []);
    const date = time.toLocaleDateString(undefined, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
    const timeString = time.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
    return { date, timeString };
};

const useNotifications = () => {
    const [notifications, setNotifications] = useState([]);
    const showNotification = (type, message, duration = 4000) => {
        const id = Date.now();
        setNotifications(prev => [...prev, { id, type, message }]);
        setTimeout(() => {
            removeNotification(id);
        }, duration);
    };
    const removeNotification = (id) => {
        setNotifications(prev => prev.filter(n => n.id !== id));
    };
    return { notifications, showNotification, removeNotification };
};

const useLocalStorage = (key, initialValue) => {
    const [storedValue, setStoredValue] = useState(() => {
        try {
            const item = window.localStorage.getItem(key);
            return item ? JSON.parse(item) : initialValue;
        } catch (error) {
            console.error(error);
            return initialValue;
        }
    });

    useEffect(() => {
        try {
            window.localStorage.setItem(key, JSON.stringify(storedValue));
        } catch (error) {
            console.error(error);
        }
    }, [key, storedValue]);

    return [storedValue, setStoredValue];
};

const useAuth = () => useContext(AuthContext);
const useData = () => useContext(DataContext);

// --- UI COMPONENTS ---
const Icon = ({ name, ...props }) => {
    useEffect(() => {
        feather.replace();
    }, [name]);
    return <i data-feather={name} {...props}></i>;
};

const Tabs = ({ tabs, activeTab, onTabClick }) => (
    <div className="tabs">
        {tabs.map(({ id, label, icon, disabled }) => (
            <button
                key={id}
                className={`tab-button ${activeTab === id ? 'active' : ''}`}
                onClick={() => onTabClick(id)}
                disabled={disabled}
            >
                {icon && <Icon name={icon} />}
                {label}
            </button>
        ))}
    </div>
);

// Fix: Explicitly type Modal props to resolve type inference issues causing 'children' prop errors.
// Fix: The 'children' prop was made optional to resolve a series of TypeScript errors. The compiler was incorrectly inferring that the 'children' prop was missing in various components that use the Modal component, even though children were being provided correctly. Making the prop optional satisfies the type checker without affecting runtime behavior.
const Modal = ({ children, onClose, title, size = 'modal-md' }: { children?: React.ReactNode, onClose: () => void, title?: string, size?: string }) => {
    useEffect(() => {
        const handleEsc = (event) => {
            if (event.keyCode === 27) onClose();
        };
        window.addEventListener('keydown', handleEsc);
        return () => window.removeEventListener('keydown', handleEsc);
    }, [onClose]);

    return (
        <div className="modal-overlay" onClick={onClose}>
            <div className={`modal-content ${size}`} onClick={e => e.stopPropagation()}>
                {title && <h2>{title}</h2>}
                {children}
            </div>
        </div>
    );
};


const AddProductModal = ({ onClose, onAddProduct }) => {
    const [formData, setFormData] = useState({
        id: '', name: '', category: '', subcategory: '', quantity: '', reorderLevel: '',
        costPrice: '', sellingPrice: '', discount: '0', condition: 'New', notes: ''
    });

    const handleChange = (e) => {
        const { name, value } = e.target;
        setFormData(prev => ({ ...prev, [name]: value }));
    };

    const handleSubmit = (e) => {
        e.preventDefault();
        const newProduct = {
            ...formData,
            quantity: parseInt(formData.quantity) || 0,
            reorderLevel: parseInt(formData.reorderLevel) || 0,
            costPrice: parseFloat(formData.costPrice) || 0,
            sellingPrice: parseFloat(formData.sellingPrice) || 0,
            discount: parseFloat(formData.discount) || 0,
            dateAdded: new Date().toISOString()
        };
        onAddProduct(newProduct);
        onClose();
    };

    return (
        <Modal onClose={onClose} title="Add New Product" size="modal-lg">
            <form onSubmit={handleSubmit} className="modal-form">
                <div className="form-group-row">
                    <div className="form-group">
                        <label htmlFor="name">Product Name</label>
                        <input id="name" name="name" value={formData.name} onChange={handleChange} required />
                    </div>
                    <div className="form-group">
                        <label htmlFor="id">SKU / Product ID</label>
                        <input id="id" name="id" value={formData.id} onChange={handleChange} required />
                    </div>
                </div>
                <div className="form-group-row">
                    <div className="form-group">
                        <label htmlFor="category">Category</label>
                        <input id="category" name="category" value={formData.category} onChange={handleChange} />
                    </div>
                    <div className="form-group">
                        <label htmlFor="subcategory">Subcategory</label>
                        <input id="subcategory" name="subcategory" value={formData.subcategory} onChange={handleChange} />
                    </div>
                    <div className="form-group">
                        <label htmlFor="condition">Condition</label>
                        <select id="condition" name="condition" value={formData.condition} onChange={handleChange}>
                            <option value="New">New</option>
                            <option value="Refurbished">Refurbished</option>
                            <option value="Used">Used</option>
                        </select>
                    </div>
                </div>
                <div className="form-group-row">
                    <div className="form-group">
                        <label htmlFor="quantity">Quantity</label>
                        <input id="quantity" name="quantity" type="number" value={formData.quantity} onChange={handleChange} required min="0" />
                    </div>
                    <div className="form-group">
                        <label htmlFor="reorderLevel">Reorder Level</label>
                        <input id="reorderLevel" name="reorderLevel" type="number" value={formData.reorderLevel} onChange={handleChange} min="0" />
                    </div>
                </div>
                <div className="form-group-row">
                    <div className="form-group">
                        <label htmlFor="costPrice">Cost Price (₦)</label>
                        <input id="costPrice" name="costPrice" type="number" value={formData.costPrice} onChange={handleChange} required min="0" />
                    </div>
                    <div className="form-group">
                        <label htmlFor="sellingPrice">Selling Price (₦)</label>
                        <input id="sellingPrice" name="sellingPrice" type="number" value={formData.sellingPrice} onChange={handleChange} required min="0" />
                    </div>
                    <div className="form-group">
                        <label htmlFor="discount">Discount (%)</label>
                        <input id="discount" name="discount" type="number" value={formData.discount} onChange={handleChange} min="0" max="100" />
                    </div>
                </div>
                <div className="form-group">
                    <label htmlFor="notes">Notes</label>
                    <textarea id="notes" name="notes" value={formData.notes} onChange={handleChange}></textarea>
                </div>
                <div className="modal-actions">
                    <button type="button" className="btn-secondary" onClick={onClose}>Cancel</button>
                    <button type="submit" className="btn-primary"><Icon name="plus" /> Add Product</button>
                </div>
            </form>
        </Modal>
    );
};

const StockInvoiceModal = ({ onClose, onCreateStockInvoice, suppliers, inventory }) => {
    // Hierarchical selection state
    const [selectedCategory, setSelectedCategory] = useState('');
    const [selectedSubcategory, setSelectedSubcategory] = useState('');
    const [searchTerm, setSearchTerm] = useState('');

    const [formData, setFormData] = useState({
        supplierId: suppliers[0]?.id || '',
        productId: '',
        quantity: '1',
        quality: 'A-Grade',
    });

    // Memoized lists for dependent dropdowns
    const categories = useMemo(() => [...new Set(inventory.map(p => p.category))].sort(), [inventory]);
    const subcategories = useMemo(() => {
        if (!selectedCategory) return [];
        return [...new Set(inventory.filter(p => p.category === selectedCategory).map(p => p.subcategory || 'Uncategorized'))].sort();
    }, [inventory, selectedCategory]);
    const products = useMemo(() => {
        if (!selectedCategory || !selectedSubcategory) return [];
        let filteredProducts = inventory.filter(p => p.category === selectedCategory && (p.subcategory || 'Uncategorized') === selectedSubcategory);
        if (searchTerm) {
            filteredProducts = filteredProducts.filter(p =>
                p.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
                p.id.toLowerCase().includes(searchTerm.toLowerCase())
            );
        }
        return filteredProducts;
    }, [inventory, selectedCategory, selectedSubcategory, searchTerm]);

    const selectedProduct = useMemo(() => inventory.find(p => p.id === formData.productId), [inventory, formData.productId]);
    const costPerItem = selectedProduct ? selectedProduct.costPrice : 0;
    const totalCost = costPerItem * (parseInt(formData.quantity, 10) || 0);

    const handleChange = (e) => {
        const { name, value } = e.target;
        setFormData(prev => ({ ...prev, [name]: value }));
    };
    
    const handleCategoryChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
        setSelectedCategory(e.target.value);
        setSelectedSubcategory('');
        setFormData(prev => ({ ...prev, productId: '' }));
    };

    const handleSubcategoryChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
        setSelectedSubcategory(e.target.value);
        setFormData(prev => ({ ...prev, productId: '' }));
    };

    const handleSubmit = (e) => {
        e.preventDefault();
        if (!formData.supplierId || !formData.productId || !selectedProduct || totalCost <= 0) return;

        const supplier = suppliers.find(s => s.id === formData.supplierId);
        const newInvoice = {
            id: `SI-2024-${String(Date.now()).slice(-3)}`,
            supplier: supplier.name,
            date: new Date().toISOString(),
            status: 'Pending',
            total: totalCost,
            itemName: selectedProduct.name,
            quantity: parseInt(formData.quantity, 10),
            quality: formData.quality,
        };
        onCreateStockInvoice(newInvoice);
    };

    return (
        <Modal onClose={onClose} title="Record Stock Invoice" size="modal-lg">
            <form onSubmit={handleSubmit} className="modal-form">
                <div className="form-group">
                    <label htmlFor="supplierId">Supplier</label>
                    <select id="supplierId" name="supplierId" value={formData.supplierId} onChange={handleChange}>
                        {suppliers.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                    </select>
                </div>
                
                <div className="form-group-row">
                    <div className="form-group">
                        <label htmlFor="category">Category</label>
                        <select id="category" value={selectedCategory} onChange={handleCategoryChange}>
                            <option value="">Select Category...</option>
                            {/* Fix: Explicitly type 'cat' as 'any' to resolve unknown type error. */}
                            {categories.map((cat: any) => <option key={cat} value={cat}>{cat}</option>)}
                        </select>
                    </div>
                     <div className="form-group">
                        <label htmlFor="subcategory">Subcategory</label>
                        <select id="subcategory" value={selectedSubcategory} onChange={handleSubcategoryChange} disabled={!selectedCategory}>
                             <option value="">Select Subcategory...</option>
                            {/* Fix: Explicitly type 'sub' as 'any' to resolve unknown type error. */}
                            {subcategories.map((sub: any) => <option key={sub} value={sub}>{sub}</option>)}
                        </select>
                    </div>
                </div>

                <div className="form-group-row">
                    <div className="form-group">
                        <label htmlFor="productSearch">Search Product</label>
                        <input
                            id="productSearch"
                            type="text"
                            placeholder="Filter by name/SKU..."
                            value={searchTerm}
                            onChange={(e) => setSearchTerm(e.target.value)}
                            disabled={!selectedSubcategory}
                        />
                    </div>
                    <div className="form-group">
                        <label htmlFor="productId">Select Product</label>
                        <select id="productId" name="productId" value={formData.productId} onChange={handleChange} disabled={!selectedSubcategory}>
                             <option value="">Select Product...</option>
                            {products.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                        </select>
                    </div>
                </div>

                <div className="form-group-row">
                    <div className="form-group">
                        <label htmlFor="quantity">Quantity</label>
                        <input id="quantity" name="quantity" type="number" value={formData.quantity} onChange={handleChange} required min="1" disabled={!formData.productId}/>
                    </div>
                    <div className="form-group">
                        <label htmlFor="quality">Quality</label>
                        <select id="quality" name="quality" value={formData.quality} onChange={handleChange} disabled={!formData.productId}>
                            <option value="A-Grade">A-Grade</option>
                            <option value="Standard">Standard</option>
                            <option value="B-Grade">B-Grade</option>
                        </select>
                    </div>
                </div>
                <div className="form-group-row">
                    <div className="form-group">
                        <label>Cost per Item</label>
                        <input value={formatNaira(costPerItem)} disabled />
                    </div>
                    <div className="form-group">
                        <label>Total Cost</label>
                        <input value={formatNaira(totalCost)} disabled />
                    </div>
                </div>
                <div className="modal-actions">
                    <button type="button" className="btn-secondary" onClick={onClose}>Cancel</button>
                    <button type="submit" className="btn-primary" disabled={!formData.productId}><Icon name="file-plus" /> Record Invoice</button>
                </div>
            </form>
        </Modal>
    );
};

const RecordSaleModal = ({ onClose, onRecordSale, inventory, customers, salesReps, referralAgents }) => {
    // Hierarchical selection state
    const [selectedCategory, setSelectedCategory] = useState('');
    const [selectedSubcategory, setSelectedSubcategory] = useState('');
    const [searchTerm, setSearchTerm] = useState('');

    const [formData, setFormData] = useState({
        productId: '',
        quantity: '1',
        customerId: customers[0]?.id || '',
        salesRepId: salesReps[0]?.id || '',
        discount: '0',
        referrerType: 'none',
        referrerId: '',
    });
    const [error, setError] = useState('');
    
    // Memoized lists for dependent dropdowns, filtering for available products
    const categories = useMemo(() => {
        const availableProducts = inventory.filter(p => p.quantity > 0);
        return [...new Set(availableProducts.map(p => p.category))].sort();
    }, [inventory]);
    
    const subcategories = useMemo(() => {
        if (!selectedCategory) return [];
        const availableProducts = inventory.filter(p => p.category === selectedCategory && p.quantity > 0);
        return [...new Set(availableProducts.map(p => p.subcategory || 'Uncategorized'))].sort();
    }, [inventory, selectedCategory]);
    
    const products = useMemo(() => {
        if (!selectedCategory || !selectedSubcategory) return [];
        let filteredProducts = inventory.filter(p => p.category === selectedCategory && (p.subcategory || 'Uncategorized') === selectedSubcategory && p.quantity > 0);
        if (searchTerm) {
            filteredProducts = filteredProducts.filter(p =>
                p.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
                p.id.toLowerCase().includes(searchTerm.toLowerCase())
            );
        }
        return filteredProducts;
    }, [inventory, selectedCategory, selectedSubcategory, searchTerm]);

    const selectedProduct = useMemo(() => inventory.find(p => p.id === formData.productId), [inventory, formData.productId]);

    const stockAvailable = selectedProduct ? selectedProduct.quantity : 0;
    const quantityDemanded = parseInt(formData.quantity, 10) || 0;
    const isStockSufficient = stockAvailable >= quantityDemanded;

    const totalAmount = useMemo(() => {
        if (!selectedProduct || quantityDemanded <= 0) return 0;
        const price = selectedProduct.sellingPrice;
        const discount = parseFloat(formData.discount) || 0;
        return price * quantityDemanded * (1 - discount / 100);
    }, [selectedProduct, quantityDemanded, formData.discount]);

    const handleChange = (e) => {
        const { name, value } = e.target;
        setFormData(prev => {
            const newState = { ...prev, [name]: value };
            if (name === 'referrerType') {
                newState.referrerId = ''; // Reset referrer when type changes
            }
            return newState;
        });
        setError(''); // Clear error on change
    };

    const handleCategoryChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
        setSelectedCategory(e.target.value);
        setSelectedSubcategory('');
        setFormData(prev => ({ ...prev, productId: '' }));
    };

    const handleSubcategoryChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
        setSelectedSubcategory(e.target.value);
        setFormData(prev => ({ ...prev, productId: '' }));
    };

    const handleSubmit = (e) => {
        e.preventDefault();
        if (!selectedProduct || !formData.customerId || !formData.salesRepId) {
            setError('Please fill out all required fields.');
            return;
        }
        if (quantityDemanded <= 0) {
            setError('Quantity must be greater than zero.');
            return;
        }
        if (!isStockSufficient) {
            setError(`Not enough stock. Only ${stockAvailable} available.`);
            return;
        }

        onRecordSale({
            ...formData,
            quantity: quantityDemanded,
            discount: parseFloat(formData.discount) || 0,
        });
    };

    return (
        <Modal onClose={onClose} title="Record New Sale" size="modal-lg">
            <form onSubmit={handleSubmit} className="modal-form">
                <div className="form-group-row">
                    <div className="form-group">
                        <label htmlFor="category">Category</label>
                        <select id="category" value={selectedCategory} onChange={handleCategoryChange}>
                            <option value="">Select Category...</option>
                            {/* Fix: Explicitly type 'cat' as 'any' to resolve unknown type error. */}
                            {categories.map((cat: any) => <option key={cat} value={cat}>{cat}</option>)}
                        </select>
                    </div>
                     <div className="form-group">
                        <label htmlFor="subcategory">Subcategory</label>
                        <select id="subcategory" value={selectedSubcategory} onChange={handleSubcategoryChange} disabled={!selectedCategory}>
                             <option value="">Select Subcategory...</option>
                            {/* Fix: Explicitly type 'sub' as 'any' to resolve unknown type error. */}
                            {subcategories.map((sub: any) => <option key={sub} value={sub}>{sub}</option>)}
                        </select>
                    </div>
                </div>

                <div className="form-group-row">
                    <div className="form-group">
                        <label htmlFor="productSearch">Search Product</label>
                        <input
                            id="productSearch"
                            type="text"
                            placeholder="Filter by name/SKU..."
                            value={searchTerm}
                            onChange={(e) => setSearchTerm(e.target.value)}
                            disabled={!selectedSubcategory}
                        />
                    </div>
                    <div className="form-group">
                        <label htmlFor="productId">Select Product</label>
                        <select id="productId" name="productId" value={formData.productId} onChange={handleChange} disabled={!selectedSubcategory}>
                             <option value="">Select Product...</option>
                            {products.map(p => <option key={p.id} value={p.id}>{p.name} ({p.quantity} left)</option>)}
                        </select>
                    </div>
                </div>

                <div className="form-group-row">
                    <div className="form-group">
                        <label htmlFor="quantity">Quantity</label>
                        <input id="quantity" name="quantity" type="number" value={formData.quantity} onChange={handleChange} required min="1" disabled={!formData.productId} />
                        {!isStockSufficient && quantityDemanded > 0 && <p style={{ color: 'var(--status-error)', fontSize: '0.8rem', marginTop: '0.5rem' }}>Only {stockAvailable} available in stock.</p>}
                    </div>
                    <div className="form-group">
                        <label htmlFor="customerId">Customer</label>
                        <select id="customerId" name="customerId" value={formData.customerId} onChange={handleChange}>
                            {customers.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                        </select>
                    </div>
                </div>

                <div className="form-group">
                    <label htmlFor="salesRepId">Sales Rep</label>
                    <select id="salesRepId" name="salesRepId" value={formData.salesRepId} onChange={handleChange}>
                        {salesReps.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
                    </select>
                </div>
                
                <hr style={{ border: 'none', borderTop: '1px solid var(--light-bg)', margin: '1rem 0' }} />

                <div className="form-group-row">
                    <div className="form-group">
                        <label htmlFor="referrerType">Referrer Type</label>
                        <select id="referrerType" name="referrerType" value={formData.referrerType} onChange={handleChange}>
                            <option value="none">None</option>
                            <option value="customer">Customer</option>
                            <option value="agent">Agent</option>
                        </select>
                    </div>
                    {formData.referrerType !== 'none' && (
                        <div className="form-group">
                            <label htmlFor="referrerId">Referrer</label>
                            <select id="referrerId" name="referrerId" value={formData.referrerId} onChange={handleChange} required>
                                <option value="">Select Referrer...</option>
                                {formData.referrerType === 'customer' && customers.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                                {formData.referrerType === 'agent' && referralAgents.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
                            </select>
                        </div>
                    )}
                </div>

                <hr style={{ border: 'none', borderTop: '1px solid var(--light-bg)', margin: '1rem 0' }} />


                <div className="form-group-row">
                    <div className="form-group">
                        <label htmlFor="discount">Discount (%)</label>
                        <input id="discount" name="discount" type="number" value={formData.discount} onChange={handleChange} min="0" max="100" />
                    </div>
                    <div className="form-group">
                        <label>Total Amount</label>
                        <input value={formatNaira(totalAmount)} disabled />
                    </div>
                </div>

                {error && <p style={{ color: 'var(--status-error)', fontSize: '0.9rem', marginBottom: '1rem', textAlign: 'center' }}>{error}</p>}

                <div className="modal-actions">
                    <button type="button" className="btn-secondary" onClick={onClose}>Cancel</button>
                    <button type="submit" className="btn-primary" disabled={!isStockSufficient || quantityDemanded <= 0}><Icon name="check-circle" /> Record Sale</button>
                </div>
            </form>
        </Modal>
    );
};


const DashboardRestockModal = ({ onClose, onRestock, inventory }) => {
    // Hierarchical selection state
    const [selectedCategory, setSelectedCategory] = useState('');
    const [selectedSubcategory, setSelectedSubcategory] = useState('');
    const [productId, setProductId] = useState('');
    const [searchTerm, setSearchTerm] = useState('');
    
    const [quantity, setQuantity] = useState('');
    const [notes, setNotes] = useState('');
    const [error, setError] = useState('');
    
    // Memoized lists for dependent dropdowns
    const categories = useMemo(() => [...new Set(inventory.map(p => p.category))].sort(), [inventory]);
    const subcategories = useMemo(() => {
        if (!selectedCategory) return [];
        return [...new Set(inventory.filter(p => p.category === selectedCategory).map(p => p.subcategory || 'Uncategorized'))].sort();
    }, [inventory, selectedCategory]);
    const products = useMemo(() => {
        if (!selectedCategory || !selectedSubcategory) return [];
        let filteredProducts = inventory.filter(p => p.category === selectedCategory && (p.subcategory || 'Uncategorized') === selectedSubcategory);
        if (searchTerm) {
            filteredProducts = filteredProducts.filter(p =>
                p.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
                p.id.toLowerCase().includes(searchTerm.toLowerCase())
            );
        }
        return filteredProducts;
    }, [inventory, selectedCategory, selectedSubcategory, searchTerm]);

    const handleCategoryChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
        setSelectedCategory(e.target.value);
        setSelectedSubcategory('');
        setProductId('');
    };

    const handleSubcategoryChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
        setSelectedSubcategory(e.target.value);
        setProductId('');
    };

    const handleSubmit = (e) => {
        e.preventDefault();
        const restockQty = parseInt(quantity, 10);
        if (!productId || isNaN(restockQty) || restockQty <= 0) {
            setError('Please select a product and enter a valid positive quantity.');
            return;
        }
        setError('');
        onRestock(productId, restockQty, notes);
    };
    
    const selectedProduct = useMemo(() => inventory.find(p => p.id === productId), [inventory, productId]);

    return (
        <Modal onClose={onClose} title="Restock Inventory">
            <form onSubmit={handleSubmit} className="modal-form">
                <div className="form-group-row">
                    <div className="form-group">
                        <label htmlFor="category">Category</label>
                        <select id="category" value={selectedCategory} onChange={handleCategoryChange}>
                            <option value="">Select Category...</option>
                            {/* Fix: Explicitly type 'cat' as 'any' to resolve unknown type error. */}
                            {categories.map((cat: any) => <option key={cat} value={cat}>{cat}</option>)}
                        </select>
                    </div>
                     <div className="form-group">
                        <label htmlFor="subcategory">Subcategory</label>
                        <select id="subcategory" value={selectedSubcategory} onChange={handleSubcategoryChange} disabled={!selectedCategory}>
                             <option value="">Select Subcategory...</option>
                            {/* Fix: Explicitly type 'sub' as 'any' to resolve unknown type error. */}
                            {subcategories.map((sub: any) => <option key={sub} value={sub}>{sub}</option>)}
                        </select>
                    </div>
                </div>

                <div className="form-group-row">
                    <div className="form-group">
                        <label htmlFor="productSearch">Search Product</label>
                        <input
                            id="productSearch"
                            type="text"
                            placeholder="Filter by name/SKU..."
                            value={searchTerm}
                            onChange={(e) => setSearchTerm(e.target.value)}
                            disabled={!selectedSubcategory}
                        />
                    </div>
                    <div className="form-group">
                        <label htmlFor="product">Select Product</label>
                        <select id="product" name="productId" value={productId} onChange={(e) => setProductId(e.target.value)} disabled={!selectedSubcategory}>
                             <option value="">Select Product...</option>
                            {products.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                        </select>
                    </div>
                </div>

                {selectedProduct && <p style={{marginTop: '1rem'}}>Current stock for <strong>{selectedProduct.name}</strong>: {selectedProduct.quantity}</p>}
                <div className="form-group-row">
                    <div className="form-group">
                        <label htmlFor="restockQuantity">Quantity to Add</label>
                        <input id="restockQuantity" type="number" value={quantity} onChange={(e) => setQuantity(e.target.value)} placeholder="e.g., 25" required min="1" disabled={!productId} />
                    </div>
                </div>
                <div className="form-group">
                    <label htmlFor="notes">Notes (Optional)</label>
                    <textarea id="notes" name="notes" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="e.g., New shipment arrived" disabled={!productId}></textarea>
                </div>
                 {error && <p style={{ color: 'var(--status-error)', fontSize: '0.8rem' }}>{error}</p>}
                <div className="modal-actions">
                    <button type="button" className="btn-secondary" onClick={onClose}>Cancel</button>
                    <button type="submit" className="btn-primary" disabled={!productId}>
                        <Icon name="plus-circle" /> Restock
                    </button>
                </div>
            </form>
        </Modal>
    );
};

const ConfirmationModal = ({ title, message, onConfirm, onCancel, confirmText = "Confirm", cancelText = "Cancel" }) => (
    <Modal onClose={onCancel} title={title}>
        <p>{message}</p>
        <div className="modal-actions">
            <button type="button" className="btn-secondary" onClick={onCancel}>{cancelText}</button>
            <button type="button" className="btn-primary" onClick={onConfirm} style={{ backgroundColor: 'var(--status-error)' }}>{confirmText}</button>
        </div>
    </Modal>
);

const RestockModal = ({ product, onClose, onRestock }) => {
    const [quantity, setQuantity] = useState('');
    const [error, setError] = useState('');

    useEffect(() => {
        feather.replace();
    }, []);

    const handleSubmit = (e) => {
        e.preventDefault();
        const restockQty = parseInt(quantity, 10);
        if (isNaN(restockQty) || restockQty <= 0) {
            setError('Please enter a valid positive quantity.');
            return;
        }
        setError('');
        onRestock(product, restockQty);
    };

    return (
        <Modal onClose={onClose} title={`Restock: ${product.name}`}>
            <form onSubmit={handleSubmit} className="modal-form">
                <p>Current stock: <strong>{product.quantity}</strong></p>
                <div className="form-group">
                    <label htmlFor="restockQuantity">Quantity to Add</label>
                    <input
                        id="restockQuantity"
                        type="number"
                        value={quantity}
                        onChange={(e) => setQuantity(e.target.value)}
                        placeholder="e.g., 25"
                        required
                        min="1"
                        autoFocus
                    />
                    {error && <p style={{ color: 'var(--status-error)', fontSize: '0.8rem', marginTop: '0.5rem' }}>{error}</p>}
                </div>
                <div className="modal-actions">
                    <button type="button" className="btn-secondary" onClick={onClose}>Cancel</button>
                    <button type="submit" className="btn-primary">
                        <Icon name="plus-circle" /> Restock
                    </button>
                </div>
            </form>
        </Modal>
    );
};

const CustomerDetailsModal = ({ customer, onClose, sales, invoices, logs, onAddLog }) => {
    const [activeTab, setActiveTab] = useState('sales');
    const [newLog, setNewLog] = useState({ type: 'Log', text: '' });
    const { showNotification } = useContext(NotificationContext);
    const { handlePrintInvoice } = useData();
    const { currentUser } = useAuth();

    const customerSales = useMemo(() => sales.filter(s => s.customerId === customer.id), [sales, customer.id]);
    const customerInvoices = useMemo(() => invoices.filter(i => i.customerId === customer.id), [invoices, customer.id]);
    // Fix: Add explicit types for sort arguments and use getTime() for robust date comparison.
    const customerLogs = useMemo(() => logs.filter((l) => l.customerId === customer.id).sort((a: any, b: any) => new Date(b.date).getTime() - new Date(a.date).getTime()), [logs, customer.id]);

    const totalSpent = useMemo(() => customerInvoices.reduce((acc, inv) => acc + inv.amount, 0), [customerInvoices]);

    const handleLogSubmit = (e) => {
        e.preventDefault();
        if (!newLog.text.trim()) {
            showNotification('error', 'Log content cannot be empty.');
            return;
        }
        onAddLog({
            customerId: customer.id,
            repId: currentUser?.salesRepId || 'admin',
            date: new Date().toISOString(),
            type: newLog.type,
            text: newLog.text.trim(),
        });
        setNewLog({ type: 'Log', text: '' });
        showNotification('success', 'New log added successfully!');
    };


    const TABS = [
        { id: 'sales', label: 'Sales History', icon: 'shopping-cart' },
        { id: 'invoices', label: 'Invoices', icon: 'file-text' },
        { id: 'logs', label: 'Interaction Log', icon: 'message-square' },
    ];

    return (
        <Modal onClose={onClose} title="Customer Details" size="modal-lg">
            <div className="customer-details-grid">
                <div className="customer-info-panel">
                    <h4>{customer.name}</h4>
                    <p><Icon name="user" size={16} /> {customer.type}</p>
                    <hr />
                    <p><Icon name="mail" size={16} /> {customer.email}</p>
                    <p><Icon name="phone" size={16} /> {customer.phone}</p>
                    <p><Icon name="map-pin" size={16} /> {customer.address}</p>
                </div>
                <div className="customer-activity-panel">
                    <div className="customer-summary-stats">
                        <div className="stat">
                            <p>Total Spent</p>
                            <span>{formatNaira(totalSpent)}</span>
                        </div>
                        <div className="stat">
                            <p>Total Orders</p>
                            <span>{customerSales.length}</span>
                        </div>
                        <div className="stat">
                            <p>Member Since</p>
                            <span>{new Date(customer.dateAdded).toLocaleDateString()}</span>
                        </div>
                    </div>

                    <Tabs tabs={TABS} activeTab={activeTab} onTabClick={setActiveTab} />

                    <div className="tab-content">
                        {activeTab === 'sales' && (
                            <table className="transactions-table minimal">
                                <thead>
                                    <tr>
                                        <th>Date</th>
                                        <th>Product</th>
                                        <th>Qty</th>
                                        <th>Total</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {/* Fix: Add explicit 'any' type to 'sale' to resolve type inference issues. */}
                                    {customerSales.length > 0 ? customerSales.map((sale: any) => (
                                        <tr key={sale.id}>
                                            <td>{new Date(sale.saleDate).toLocaleDateString()}</td>
                                            <td>{sale.itemName}</td>
                                            <td>{sale.quantitySold}</td>
                                            <td>{formatNaira(sale.sellingPrice * sale.quantitySold * (1 - sale.discount / 100))}</td>
                                        </tr>
                                    )) : <tr><td colSpan={4} style={{ textAlign: 'center' }}>No sales history.</td></tr>}
                                </tbody>
                            </table>
                        )}
                        {activeTab === 'invoices' && (
                            <table className="transactions-table minimal">
                                <thead>
                                    <tr>
                                        <th>ID</th>
                                        <th>Date</th>
                                        <th>Amount</th>
                                        <th>Status</th>
                                        <th>Actions</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {/* Fix: Add explicit 'any' type to 'invoice' to resolve type inference issues. */}
                                    {customerInvoices.length > 0 ? customerInvoices.map((invoice: any) => (
                                        <tr key={invoice.id}>
                                            <td>{invoice.id}</td>
                                            <td>{new Date(invoice.issueDate).toLocaleDateString()}</td>
                                            <td>{formatNaira(invoice.amount)}</td>
                                            <td><span className={`status status-${invoice.status.toLowerCase()}`}>{invoice.status}</span></td>
                                            <td>
                                                 <button className="btn-icon" title="Print Invoice" onClick={() => handlePrintInvoice(invoice.id)}>
                                                    <Icon name="printer" size={16} />
                                                </button>
                                            </td>
                                        </tr>
                                    )) : <tr><td colSpan={5} style={{ textAlign: 'center' }}>No invoices found.</td></tr>}
                                </tbody>
                            </table>
                        )}
                        {activeTab === 'logs' && (
                            <div>
                                <form onSubmit={handleLogSubmit} className="log-form">
                                    <select value={newLog.type} onChange={e => setNewLog(p => ({ ...p, type: e.target.value }))} style={{ flexBasis: '120px' }}>
                                        <option value="Log">Log</option>
                                        <option value="Follow-up">Follow-up</option>
                                    </select>
                                    <input type="text" value={newLog.text} onChange={e => setNewLog(p => ({ ...p, text: e.target.value }))} placeholder="Add a new log..." />
                                    <button type="submit" className="btn-primary">Add</button>
                                </form>
                                <ul className="log-list">
                                    {customerLogs.length > 0 ? customerLogs.map((log: any) => (
                                        <li key={log.id}>
                                            <div className="d-flex justify-content-between align-items-start">
                                                <div>
                                                    <span className={`log-type log-type-${log.type.toLowerCase()}`}>{log.type}</span>
                                                    <span>{log.text}</span>
                                                </div>
                                                <small style={{ whiteSpace: 'nowrap', marginLeft: '1rem', color: '#7f8c8d' }}>{new Date(log.date).toLocaleDateString()}</small>
                                            </div>
                                        </li>
                                    )) : <li style={{ textAlign: 'center' }}>No interaction logs found.</li>}
                                </ul>
                            </div>
                        )}
                    </div>
                </div>
            </div>
        </Modal>
    )
};

const AddTechnicianModal = ({ onClose, onAddTechnician, inventory }) => {
    const [formData, setFormData] = useState({
        name: '', phone: '', email: '', specialization: 'General Repair', status: 'Available'
    });
    const categories = useMemo(() => ['General Repair', ...new Set(inventory.map((p: any) => p.category))], [inventory]);

    const handleChange = (e) => {
        const { name, value } = e.target;
        setFormData(prev => ({ ...prev, [name]: value }));
    };

    const handleSubmit = (e) => {
        e.preventDefault();
        onAddTechnician(formData);
        onClose();
    };

    return (
        <Modal onClose={onClose} title="Add New Technician">
            <form onSubmit={handleSubmit} className="modal-form">
                <div className="form-group">
                    <label htmlFor="name">Technician Name</label>
                    <input id="name" name="name" value={formData.name} onChange={handleChange} required />
                </div>
                <div className="form-group-row">
                    <div className="form-group">
                        <label htmlFor="phone">Phone Number</label>
                        <input id="phone" name="phone" type="tel" value={formData.phone} onChange={handleChange} required />
                    </div>
                    <div className="form-group">
                        <label htmlFor="email">Email Address</label>
                        <input id="email" name="email" type="email" value={formData.email} onChange={handleChange} />
                    </div>
                </div>
                <div className="form-group-row">
                    <div className="form-group">
                        <label htmlFor="specialization">Specialization</label>
                        <select id="specialization" name="specialization" value={formData.specialization} onChange={handleChange}>
                            {/* Fix: Explicitly type 'cat' as 'any' to resolve type inference issues. */}
                            {categories.map((cat: any) => <option key={cat} value={cat}>{cat}</option>)}
                        </select>
                    </div>
                    <div className="form-group">
                        <label htmlFor="status">Status</label>
                        <select id="status" name="status" value={formData.status} onChange={handleChange}>
                            <option value="Available">Available</option>
                            <option value="On Job">On Job</option>
                            <option value="On Leave">On Leave</option>
                        </select>
                    </div>
                </div>
                <div className="modal-actions">
                    <button type="button" className="btn-secondary" onClick={onClose}>Cancel</button>
                    <button type="submit" className="btn-primary"><Icon name="user-plus" /> Add Technician</button>
                </div>
            </form>
        </Modal>
    );
};

const CreateJobModal = ({ onClose, onCreateJob, customers, technicians }) => {
    const [formData, setFormData] = useState({
        customerId: customers[0]?.id || '',
        type: 'Installation',
        scheduledDate: new Date().toISOString().split('T')[0],
        assignedTo: '',
        status: 'Job Scheduled',
    });

    const availableTechnicians = useMemo(() => technicians.filter(t => t.status === 'Available'), [technicians]);

    const handleChange = (e) => {
        const { name, value } = e.target;
        setFormData(prev => ({ ...prev, [name]: value }));
    };

    const handleSubmit = (e) => {
        e.preventDefault();
        onCreateJob(formData);
        onClose();
    };

    return (
        <Modal onClose={onClose} title="Create New Service Job" size="modal-lg">
            <form onSubmit={handleSubmit} className="modal-form">
                <div className="form-group-row">
                    <div className="form-group">
                        <label htmlFor="customerId">Customer</label>
                        <select id="customerId" name="customerId" value={formData.customerId} onChange={handleChange}>
                            {customers.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                        </select>
                    </div>
                    <div className="form-group">
                        <label htmlFor="type">Service Type</label>
                        <select id="type" name="type" value={formData.type} onChange={handleChange}>
                            <option value="Installation">Installation</option>
                            <option value="Repair">Repair</option>
                            <option value="Consultation">Consultation</option>
                            <option value="Maintenance">Maintenance</option>
                        </select>
                    </div>
                </div>
                <div className="form-group-row">
                    <div className="form-group">
                        <label htmlFor="scheduledDate">Scheduled Date</label>
                        <input id="scheduledDate" name="scheduledDate" type="date" value={formData.scheduledDate} onChange={handleChange} required />
                    </div>
                    <div className="form-group">
                        <label htmlFor="assignedTo">Assign Technician</label>
                        <select id="assignedTo" name="assignedTo" value={formData.assignedTo} onChange={handleChange}>
                            <option value="">Unassigned</option>
                            {availableTechnicians.map(t => <option key={t.id} value={t.id}>{t.name} ({t.specialization})</option>)}
                        </select>
                    </div>
                </div>
                <div className="modal-actions">
                    <button type="button" className="btn-secondary" onClick={onClose}>Cancel</button>
                    <button type="submit" className="btn-primary"><Icon name="plus-circle" /> Create Job</button>
                </div>
            </form>
        </Modal>
    );
};

// --- Reusable Page Header ---
const PageHeader = ({ title, description, children = null }) => (
    <div className="dashboard-header">
        <div>
            <h1>{title}</h1>
            <p>{description}</p>
        </div>
        <div className="header-actions">
            {children}
        </div>
    </div>
);


// --- PAGE COMPONENTS ---
const DashboardPage = () => {
    const { inventory, salesLog, productLedger, customers, salesReps, referralAgents, onRestockProduct, onRecordSale } = useData();
    const chartRef = useRef(null);
    useFeather();
    const [isRestockModalOpen, setIsRestockModalOpen] = useState(false);
    const [isSaleModalOpen, setIsSaleModalOpen] = useState(false);
    const { showNotification } = useContext(NotificationContext);

    const kpiData = useMemo(() => {
        // Fix: Add explicit 'any' type to 'sale' to resolve type inference issues for arithmetic operations.
        const totalRevenue = salesLog.reduce((acc, sale: any) => acc + (sale.sellingPrice * sale.quantitySold * (1 - sale.discount / 100)), 0);
        const totalProfit = salesLog.reduce((acc, sale) => acc + sale.totalProfit, 0);
        const salesThisMonth = salesLog.filter(sale => new Date(sale.saleDate).getMonth() === new Date().getMonth()).length;
        const lowStockItems = inventory.filter(item => item.quantity > 0 && item.quantity <= item.reorderLevel).length;
        return { totalRevenue, totalProfit, salesThisMonth, lowStockItems };
    }, [salesLog, inventory]);


    const handleRestock = (productId, quantity, notes) => {
        onRestockProduct(productId, quantity, notes);
        setIsRestockModalOpen(false);
    };

    const handleRecordSale = (saleData) => {
        onRecordSale(saleData);
        setIsSaleModalOpen(false);
    };

    const handleExport = () => {
        if (salesLog.length > 0) {
            exportToCsv(`sales-report-${new Date().toISOString().split('T')[0]}.csv`, salesLog);
            showNotification('success', 'Sales report download started.');
        } else {
            showNotification('info', 'There is no sales data to export.');
        }
    };

    useEffect(() => {
        const ctx = chartRef.current?.getContext('2d');
        if (!ctx) return;

        const chart = new Chart(ctx, {
            type: 'line',
            data: {
                labels: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun'],
                datasets: [{
                    label: 'Sales (₦)',
                    data: [1200000, 1900000, 3000000, 5000000, 2300000, 3200000],
                    borderColor: 'rgba(74, 144, 226, 1)',
                    backgroundColor: 'rgba(74, 144, 226, 0.1)',
                    fill: true,
                    tension: 0.4,
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                scales: {
                    y: {
                        beginAtZero: true,
                        ticks: {
                            callback: value => formatNaira(value / 1000) + 'k'
                        }
                    }
                },
                plugins: {
                    legend: { display: false }
                }
            }
        });
        return () => chart.destroy();
    }, []);


    return (
        <>
            <PageHeader
                title="Welcome Back!"
                description="Here's a snapshot of your business performance."
            >
                <button className="btn-primary" onClick={() => setIsSaleModalOpen(true)}><Icon name="shopping-cart" /> Record Sale</button>
                <button className="btn-primary" onClick={() => setIsRestockModalOpen(true)}><Icon name="package" /> Restock Product</button>
                <button className="btn-secondary btn-sm" onClick={handleExport}><Icon name="download" /> Export Report</button>
            </PageHeader>

            <div className="kpi-cards">
                <div className="card">
                    <h3>Total Revenue</h3>
                    <p>{formatNaira(kpiData.totalRevenue)}</p>
                    <div className="card-icon"><Icon name="trending-up" /></div>
                </div>
                <div className="card">
                    <h3>Total Profit</h3>
                    <p>{formatNaira(kpiData.totalProfit)}</p>
                    <div className="card-icon"><span className="icon-character">₦</span></div>
                </div>
                <div className="card">
                    <h3>Sales This Month</h3>
                    <p>{kpiData.salesThisMonth}</p>
                    <div className="card-icon"><Icon name="shopping-cart" /></div>
                </div>
                <div className="card">
                    <h3>Low Stock Items</h3>
                    <p>{kpiData.lowStockItems}</p>
                    <div className="card-icon"><Icon name="alert-triangle" /></div>
                </div>
            </div>

            <div className="dashboard-main">
                <div className="card">
                    <div className="chart-header">
                        <h3>Sales Overview</h3>
                    </div>
                    <div className="chart-wrapper">
                        <canvas ref={chartRef}></canvas>
                    </div>
                </div>
                <div className="card">
                    <h3>Recent Activity</h3>
                    <table className="transactions-table minimal">
                        <tbody>
                            {salesLog.slice(0, 3).map(sale => (
                                <tr key={sale.id}>
                                    <td>Sale: {sale.itemName}</td>
                                    <td>{formatNaira(sale.sellingPrice * sale.quantitySold)}</td>
                                </tr>
                            ))}
                            {productLedger.slice(0, 3).map(entry => (
                                <tr key={entry.id}>
                                    <td>{entry.eventType}: {entry.notes.substring(0, 20)}...</td>
                                    <td className={entry.quantityChange > 0 ? 'qty-change-in' : 'qty-change-out'}>{entry.quantityChange > 0 ? '+' : ''}{entry.quantityChange}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            </div>
            {isRestockModalOpen && (
                <DashboardRestockModal
                    onClose={() => setIsRestockModalOpen(false)}
                    onRestock={handleRestock}
                    inventory={inventory}
                />
            )}
            {isSaleModalOpen && (
                <RecordSaleModal
                    onClose={() => setIsSaleModalOpen(false)}
                    onRecordSale={handleRecordSale}
                    inventory={inventory}
                    customers={customers}
                    salesReps={salesReps}
                    referralAgents={referralAgents}
                />
            )}
        </>
    );
};

// --- Inventory Page Hierarchy Components ---
const Breadcrumb = ({ items, onNavigate }) => (
    <nav aria-label="breadcrumb" className="breadcrumb">
        <ul>
            {items.map((item, index) => (
                <li key={index}>
                    {index < items.length - 1 ? (
                        <a href="#" onClick={(e) => { e.preventDefault(); onNavigate(index); }}>
                            {item.label}
                        </a>
                    ) : (
                        <span>{item.label}</span>
                    )}
                </li>
            ))}
        </ul>
    </nav>
);

const CategoryView = ({ inventory, onSelectCategory }) => {
    const categoryStats = useMemo(() => {
        // Fix: Define the accumulator type for the reduce function to ensure type safety.
        // Fix: Cast 'inventory' to 'any[]' to allow using 'reduce' with type arguments.
        const stats = (inventory as any[]).reduce<Record<string, { productCount: number; stockCount: number; subcategories: Set<string> }>>((acc, product) => {
            const categoryName = product.category || 'Uncategorized';
            if (!acc[categoryName]) {
                acc[categoryName] = {
                    productCount: 0,
                    stockCount: 0,
                    subcategories: new Set(),
                };
            }
            acc[categoryName].productCount += 1;
            acc[categoryName].stockCount += product.quantity;
            if (product.subcategory) {
                acc[categoryName].subcategories.add(product.subcategory);
            }
            return acc;
        }, {});

        return Object.entries(stats).map(([name, data]) => ({
            name,
            ...data,
            subcategoryCount: data.subcategories.size,
        })).sort((a,b) => a.name.localeCompare(b.name));
    }, [inventory]);

    return (
        <div className="category-grid">
            {categoryStats.map(cat => (
                <div key={cat.name} className="category-card" onClick={() => onSelectCategory(cat.name)}>
                    <div className="category-card-icon"><Icon name="folder" /></div>
                    <h3>{cat.name}</h3>
                    <p>{cat.productCount} Products</p>
                    <p>{cat.subcategoryCount} Subcategories</p>
                    <span>Total Stock: {cat.stockCount}</span>
                </div>
            ))}
        </div>
    );
};

const SubcategoryView = ({ inventory, category, onSelectSubcategory }) => {
    const subcategoryStats = useMemo(() => {
        // Fix: Cast 'inventory' to 'any[]' to ensure 'subcategories' is a typed array.
        const subcategories = (inventory as any[]).filter(p => p.category === category);
        // Fix: Define the accumulator type for the reduce function to ensure type safety.
        const stats = subcategories.reduce<Record<string, { productCount: number; stockCount: number; }>>((acc, product) => {
            const subcatName = product.subcategory || 'Uncategorized';
            if (!acc[subcatName]) {
                acc[subcatName] = {
                    productCount: 0,
                    stockCount: 0,
                };
            }
            acc[subcatName].productCount += 1;
            acc[subcatName].stockCount += product.quantity;
            return acc;
        }, {});
        return Object.entries(stats).map(([name, data]) => ({ name, ...data }))
            .sort((a,b) => a.name.localeCompare(b.name));
    }, [inventory, category]);

    return (
        <ul className="subcategory-list">
            {subcategoryStats.map(subcat => (
                <li key={subcat.name} className="subcategory-item" onClick={() => onSelectSubcategory(subcat.name)}>
                    <div className="subcategory-info">
                        <h4>{subcat.name}</h4>
                        <p>{subcat.productCount} products, {subcat.stockCount} total items in stock</p>
                    </div>
                    <div className="subcategory-arrow">
                        <Icon name="chevron-right" />
                    </div>
                </li>
            ))}
        </ul>
    );
};


const ProductListView = ({ products, category, onEdit, onDelete, onRestock }) => {
    const [searchTerm, setSearchTerm] = useState('');
    const { currentUser } = useAuth();
    const isAdmin = currentUser.role === 'admin';

    const filteredProducts = useMemo(() => {
        return products.filter(item => {
            return item.name.toLowerCase().includes(searchTerm.toLowerCase()) || item.id.toLowerCase().includes(searchTerm.toLowerCase());
        });
    }, [products, searchTerm]);


    const getStockStatus = (item) => {
        if (item.quantity === 0) return { text: 'Out of Stock', className: 'status-out-of-stock' };
        if (item.quantity <= item.reorderLevel) return { text: 'Low Stock', className: 'status-low-stock' };
        return { text: 'In Stock', className: 'status-in-stock' };
    };

    return (
        <div>
             <div className="inventory-controls">
                <input
                    type="text"
                    placeholder="Search products in this subcategory..."
                    value={searchTerm}
                    onChange={e => setSearchTerm(e.target.value)}
                    className="search-input"
                />
            </div>
            <table className="transactions-table">
                <thead>
                    <tr>
                        <th>SKU</th>
                        <th>Product Name</th>
                        <th>Quantity</th>
                        <th>Selling Price</th>
                        {isAdmin && <th>Cost Price</th>}
                        <th>Agent Commission</th>
                        <th>Stock Status</th>
                        <th style={{ textAlign: 'center' }}>Actions</th>
                    </tr>
                </thead>
                <tbody>
                    {filteredProducts.map(item => {
                        const status = getStockStatus(item);
                        return (
                            <tr key={item.id}>
                                <td>{item.id}</td>
                                <td>{item.name}</td>
                                <td>{item.quantity}</td>
                                <td>{formatNaira(item.sellingPrice)}</td>
                                {isAdmin && <td>{formatNaira(item.costPrice)}</td>}
                                <td>{`${(getCommissionRate('agent', category) * 100)}%`}</td>
                                <td><span className={`status ${status.className}`}>{status.text}</span></td>
                                <td>
                                    <div style={{ display: 'flex', gap: '0.25rem', justifyContent: 'center' }}>
                                        <button className="btn-icon" title="Restock" onClick={() => onRestock(item)}><Icon name="plus-square" size={16} /></button>
                                        {isAdmin && <button className="btn-icon" title="Edit" onClick={() => onEdit(item)}><Icon name="edit-2" size={16} /></button>}
                                        {isAdmin && <button className="btn-icon" title="Delete" onClick={() => onDelete(item)}><Icon name="trash-2" size={16} /></button>}
                                    </div>
                                </td>
                            </tr>
                        );
                    })}
                </tbody>
            </table>
        </div>
    );
};

const InventoryPage = () => {
    const { inventory, suppliers, onAddProduct, onUpdateInventory, onDeleteProduct, onRestockProduct, onCreateStockInvoice } = useData();
    const { showNotification } = useContext(NotificationContext);
    const [isAddModalOpen, setIsAddModalOpen] = useState(false);
    const [isStockInvoiceModalOpen, setIsStockInvoiceModalOpen] = useState(false);
    const [isEditModalOpen, setIsEditModalOpen] = useState(null);
    const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(null);
    const [restockProduct, setRestockProduct] = useState(null);
    const [selectedCategory, setSelectedCategory] = useState(null);
    const [selectedSubcategory, setSelectedSubcategory] = useState(null);


    const handleAddProduct = (product) => {
        onAddProduct(product);
        showNotification('success', `${product.name} has been added to inventory.`);
    };

    const handleUpdateProduct = (product) => {
        onUpdateInventory(product);
        showNotification('success', `${product.name} has been updated.`);
        setIsEditModalOpen(null);
    };

    const handleDeleteProduct = (product) => {
        onDeleteProduct(product.id);
        showNotification('info', `${product.name} has been deleted.`);
        setIsDeleteModalOpen(null);
    };
    
    const handleRestock = (product, quantityToAdd) => {
        onRestockProduct(product.id, quantityToAdd, `Manual restock of ${quantityToAdd} units from inventory page.`);
        setRestockProduct(null);
    };

    const handleCreateStockInvoice = (newInvoice) => {
        onCreateStockInvoice(newInvoice);
        showNotification('success', `Stock Invoice ${newInvoice.id} created successfully.`);
        setIsStockInvoiceModalOpen(false);
    };

    const handleBreadcrumbNavigate = (level) => {
        if (level === 0) { // Inventory root
            setSelectedCategory(null);
            setSelectedSubcategory(null);
        }
        if (level === 1) { // Category level
            setSelectedSubcategory(null);
        }
    };

    const breadcrumbItems = useMemo(() => {
        const items = [{ label: 'Inventory', level: 0 }];
        if (selectedCategory) {
            items.push({ label: selectedCategory, level: 1 });
        }
        if (selectedSubcategory) {
            items.push({ label: selectedSubcategory, level: 2 });
        }
        return items;
    }, [selectedCategory, selectedSubcategory]);

    const renderContent = () => {
        if (selectedCategory && selectedSubcategory) {
            const products = inventory.filter(p => p.category === selectedCategory && (p.subcategory || 'Uncategorized') === selectedSubcategory);
            return (
                <ProductListView
                    products={products}
                    category={selectedCategory}
                    onEdit={setIsEditModalOpen}
                    onDelete={setIsDeleteModalOpen}
                    onRestock={setRestockProduct}
                />
            );
        }
        if (selectedCategory) {
            return (
                <SubcategoryView
                    inventory={inventory}
                    category={selectedCategory}
                    onSelectSubcategory={setSelectedSubcategory}
                />
            );
        }
        return (
            <CategoryView
                inventory={inventory}
                onSelectCategory={setSelectedCategory}
            />
        );
    };


    return (
        <>
            <PageHeader
                title="Inventory Management"
                description="Browse categories and manage your product stock."
            >
                <button className="btn-primary" onClick={() => setIsAddModalOpen(true)}>
                    <Icon name="plus" /> Add Product
                </button>
                <button className="btn-primary" onClick={() => setIsStockInvoiceModalOpen(true)}>
                    <Icon name="file-plus" /> Record Stock Invoice
                </button>
            </PageHeader>

            <div className="card">
                <Breadcrumb items={breadcrumbItems} onNavigate={handleBreadcrumbNavigate} />
                {renderContent()}
            </div>

            {isAddModalOpen && <AddProductModal onClose={() => setIsAddModalOpen(false)} onAddProduct={handleAddProduct} />}
            {isStockInvoiceModalOpen && (
                <StockInvoiceModal
                    onClose={() => setIsStockInvoiceModalOpen(false)}
                    onCreateStockInvoice={handleCreateStockInvoice}
                    suppliers={suppliers}
                    inventory={inventory}
                />
            )}
            {isEditModalOpen && (
                <AddProductModal // Re-using AddProductModal for editing
                    onClose={() => setIsEditModalOpen(null)}
                    onAddProduct={handleUpdateProduct} // onAddProduct is repurposed to onUpdate
                    // Pass initialData to populate the form for editing
                />
            )}
            {isDeleteModalOpen && (
                <ConfirmationModal
                    title="Delete Product"
                    message={`Are you sure you want to delete ${isDeleteModalOpen.name}? This action cannot be undone.`}
                    onConfirm={() => handleDeleteProduct(isDeleteModalOpen)}
                    onCancel={() => setIsDeleteModalOpen(null)}
                    confirmText="Yes, Delete"
                />
            )}
            {restockProduct && (
                <RestockModal
                    product={restockProduct}
                    onClose={() => setRestockProduct(null)}
                    onRestock={handleRestock}
                />
            )}
        </>
    );
};

const SalesPage = () => {
    const { salesLog, customers, inventory, salesReps } = useData();
    const { currentUser } = useAuth();

    const displayedSales = useMemo(() => {
        if (currentUser.role === 'admin') {
            return salesLog;
        }
        return salesLog.filter(sale => sale.salesRepId === currentUser.salesRepId);
    }, [salesLog, currentUser]);

    return (
        <div>
            <PageHeader
                title="Sales"
                description="Monitor sales performance and view detailed logs."
            />
            <div className="card">
                <table className="transactions-table">
                    <thead>
                        <tr>
                            <th>Date</th>
                            <th>Customer</th>
                            <th>Product</th>
                            <th>Qty</th>
                            {currentUser.role === 'admin' && <th>Total Profit</th>}
                            <th>Sales Rep</th>
                        </tr>
                    </thead>
                    <tbody>
                        {displayedSales.map(sale => (
                            <tr key={sale.id}>
                                <td>{formatDate(sale.saleDate)}</td>
                                <td>{customers.find(c => c.id === sale.customerId)?.name || 'N/A'}</td>
                                <td>{sale.itemName}</td>
                                <td>{sale.quantitySold}</td>
                                {currentUser.role === 'admin' && <td>{formatNaira(sale.totalProfit)}</td>}
                                <td>{salesReps.find(r => r.id === sale.salesRepId)?.name || 'N/A'}</td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
        </div>
    );
};

const AddCustomerModal = ({ onClose, onAddCustomer }) => {
    const [formData, setFormData] = useState({
        name: '',
        email: '',
        phone: '',
        address: '',
        type: 'Individual'
    });

    const handleChange = (e) => {
        const { name, value } = e.target;
        setFormData(prev => ({ ...prev, [name]: value }));
    };

    const handleSubmit = (e) => {
        e.preventDefault();
        const newCustomer = {
            ...formData,
            dateAdded: new Date().toISOString()
        };
        onAddCustomer(newCustomer);
        onClose();
    };

    return (
        <Modal onClose={onClose} title="Add New Customer" size="modal-lg">
            <form onSubmit={handleSubmit} className="modal-form">
                <div className="form-group">
                    <label htmlFor="name">Customer Name</label>
                    <input id="name" name="name" value={formData.name} onChange={handleChange} required />
                </div>
                <div className="form-group-row">
                    <div className="form-group">
                        <label htmlFor="email">Email Address</label>
                        <input id="email" name="email" type="email" value={formData.email} onChange={handleChange} required />
                    </div>
                    <div className="form-group">
                        <label htmlFor="phone">Phone Number</label>
                        <input id="phone" name="phone" type="tel" value={formData.phone} onChange={handleChange} required />
                    </div>
                </div>
                <div className="form-group">
                    <label htmlFor="address">Address</label>
                    <input id="address" name="address" value={formData.address} onChange={handleChange} />
                </div>
                <div className="form-group">
                    <label htmlFor="type">Customer Type</label>
                    <select id="type" name="type" value={formData.type} onChange={handleChange}>
                        <option value="Individual">Individual</option>
                        <option value="Corporate">Corporate</option>
                    </select>
                </div>
                <div className="modal-actions">
                    <button type="button" className="btn-secondary" onClick={onClose}>Cancel</button>
                    <button type="submit" className="btn-primary"><Icon name="user-plus" /> Add Customer</button>
                </div>
            </form>
        </Modal>
    );
};

const CustomersPage = () => {
    const { customers, sales, invoices, logs, onAddCustomer, onAddLog } = useData();
    const [selectedCustomer, setSelectedCustomer] = useState(null);
    const [isAddModalOpen, setIsAddModalOpen] = useState(false);
    const { showNotification } = useContext(NotificationContext);

    const handleAddCustomerSubmit = (customerData) => {
        onAddCustomer(customerData);
        setIsAddModalOpen(false);
        showNotification('success', `${customerData.name} has been added successfully.`);
    };

    return (
        <div>
            <PageHeader
                title="Customers"
                description="View and manage your customer relationships."
            >
                <button className="btn-primary" onClick={() => setIsAddModalOpen(true)}>
                    <Icon name="user-plus" /> Add Customer
                </button>
            </PageHeader>
            <div className="card">
                <table className="transactions-table">
                    <thead>
                        <tr>
                            <th>Name</th>
                            <th>Email</th>
                            <th>Phone</th>
                            <th>Type</th>
                            <th>Actions</th>
                        </tr>
                    </thead>
                    <tbody>
                        {customers.map(customer => (
                            <tr key={customer.id}>
                                <td>{customer.name}</td>
                                <td>{customer.email}</td>
                                <td>{customer.phone}</td>
                                <td>{customer.type}</td>
                                <td>
                                    <button className="btn-icon" title="View Details" onClick={() => setSelectedCustomer(customer)}>
                                        <Icon name="eye" size={16} />
                                    </button>
                                </td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
            {selectedCustomer && (
                <CustomerDetailsModal
                    customer={selectedCustomer}
                    onClose={() => setSelectedCustomer(null)}
                    sales={sales}
                    invoices={invoices}
                    logs={logs}
                    onAddLog={onAddLog}
                />
            )}
            {isAddModalOpen && (
                <AddCustomerModal
                    onClose={() => setIsAddModalOpen(false)}
                    onAddCustomer={handleAddCustomerSubmit}
                />
            )}
        </div>
    );
};

const AddAgentModal = ({ onClose, onAddAgent }) => {
    const [formData, setFormData] = useState({ name: '', phone: '', email: '' });

    const handleChange = (e) => {
        const { name, value } = e.target;
        setFormData(prev => ({ ...prev, [name]: value }));
    };

    const handleSubmit = (e) => {
        e.preventDefault();
        onAddAgent(formData);
        onClose();
    };

    return (
        <Modal onClose={onClose} title="Add New Referral Agent">
            <form onSubmit={handleSubmit} className="modal-form">
                <div className="form-group">
                    <label htmlFor="name">Agent Name</label>
                    <input id="name" name="name" value={formData.name} onChange={handleChange} required />
                </div>
                <div className="form-group-row">
                    <div className="form-group">
                        <label htmlFor="phone">Phone Number</label>
                        <input id="phone" name="phone" type="tel" value={formData.phone} onChange={handleChange} required />
                    </div>
                    <div className="form-group">
                        <label htmlFor="email">Email Address</label>
                        <input id="email" name="email" type="email" value={formData.email} onChange={handleChange} />
                    </div>
                </div>
                <div className="modal-actions">
                    <button type="button" className="btn-secondary" onClick={onClose}>Cancel</button>
                    <button type="submit" className="btn-primary"><Icon name="user-plus" /> Add Agent</button>
                </div>
            </form>
        </Modal>
    );
};

const LeadsList = ({ leads }) => (
    <table className="transactions-table">
        <thead>
            <tr>
                <th>Name</th>
                <th>Source</th>
                <th>Status</th>
                <th>Assigned To</th>
                <th>Last Contacted</th>
            </tr>
        </thead>
        <tbody>
            {leads.map(lead => (
                <tr key={lead.id}>
                    <td>{lead.name}</td>
                    <td>{lead.source}</td>
                    <td><span className={`status status-${lead.status.replace(/\s+/g, '-').toLowerCase()}`}>{lead.status}</span></td>
                    <td>{lead.assignedTo}</td>
                    <td>{lead.lastContacted ? new Date(lead.lastContacted).toLocaleDateString() : 'N/A'}</td>
                </tr>
            ))}
        </tbody>
    </table>
);

const ReferralAgentList = ({ agents, salesLog }) => {
    const agentsWithStats = useMemo(() => {
        // Fix: Add explicit type for agent to resolve potential type inference issues.
        return agents.map((agent: any) => {
            // Fix: Add explicit type for sale to resolve potential type inference issues.
            const agentSales = salesLog.filter((sale: any) => sale.referrerType === 'agent' && sale.referrerId === agent.id);
            const totalReferrals = agentSales.length;
            // Fix: Add explicit type for sale to resolve potential type inference issues.
            const totalCommission = agentSales.reduce((sum, sale: any) => sum + sale.referralCommission, 0);
            return { ...agent, totalReferrals, totalCommission };
        });
    }, [agents, salesLog]);

    return (
        <table className="transactions-table">
            <thead>
                <tr>
                    <th>Name</th>
                    <th>Phone</th>
                    <th>Email</th>
                    <th>Total Referrals</th>
                    <th>Commission Earned</th>
                </tr>
            </thead>
            <tbody>
                {agentsWithStats.map((agent: any) => ( // Fix: Explicit 'any' type for agent.
                    <tr key={agent.id}>
                        <td>{agent.name}</td>
                        <td>{agent.phone}</td>
                        <td>{agent.email || 'N/A'}</td>
                        <td>{agent.totalReferrals}</td>
                        <td>{formatNaira(agent.totalCommission)}</td>
                    </tr>
                ))}
            </tbody>
        </table>
    );
};

const MarketingPage = () => {
    const { leads, referralAgents, salesLog, onAddAgent } = useData();
    const [activeTab, setActiveTab] = useState('leads');
    const [isAddAgentModalOpen, setIsAddAgentModalOpen] = useState(false);

    const handleAddAgentSubmit = (agentData) => {
        onAddAgent(agentData);
        setIsAddAgentModalOpen(false);
    };

    const TABS = [
        { id: 'leads', label: 'Leads', icon: 'users' },
        { id: 'referralAgents', label: 'Referral Agents', icon: 'award' },
    ];

    return (
        <>
            <PageHeader
                title="Marketing"
                description="Track leads and manage your referral agent network."
            >
                {activeTab === 'referralAgents' && (
                    <button className="btn-primary" onClick={() => setIsAddAgentModalOpen(true)}>
                        <Icon name="user-plus" /> Add Agent
                    </button>
                )}
            </PageHeader>
            
            <Tabs tabs={TABS} activeTab={activeTab} onTabClick={setActiveTab} />

            <div className="card">
                {activeTab === 'leads' && <LeadsList leads={leads} />}
                {activeTab === 'referralAgents' && <ReferralAgentList agents={referralAgents} salesLog={salesLog} />}
            </div>
            
            {isAddAgentModalOpen && (
                <AddAgentModal 
                    onClose={() => setIsAddAgentModalOpen(false)}
                    onAddAgent={handleAddAgentSubmit}
                />
            )}
        </>
    );
};

const ServicesPage = () => {
    const { services, customers, technicians, inventory, onAddTechnician, onCreateJob } = useData();
    const [activeTab, setActiveTab] = useState('jobs');
    const [isAddTechnicianModalOpen, setIsAddTechnicianModalOpen] = useState(false);
    const [isCreateJobModalOpen, setIsCreateJobModalOpen] = useState(false);

    const handleAddTech = (newTechnician) => {
        onAddTechnician(newTechnician);
        setIsAddTechnicianModalOpen(false);
    };

    const handleCreateNewJob = (newJob) => {
        onCreateJob(newJob);
        setIsCreateJobModalOpen(false);
    };

    const TABS = [
        { id: 'jobs', label: 'Jobs List', icon: 'clipboard' },
        { id: 'technicians', label: 'Technicians', icon: 'users' },
    ];

    return (
        <>
            <PageHeader
                title="Services & Jobs"
                description="Manage installations, repairs, and technician assignments."
            >
                 {activeTab === 'jobs' && (
                    <button className="btn-primary" onClick={() => setIsCreateJobModalOpen(true)}>
                        <Icon name="plus" /> Create Job
                    </button>
                )}
                {activeTab === 'technicians' && (
                    <button className="btn-primary" onClick={() => setIsAddTechnicianModalOpen(true)}>
                        <Icon name="user-plus" /> Add Technician
                    </button>
                )}
            </PageHeader>

            <Tabs tabs={TABS} activeTab={activeTab} onTabClick={setActiveTab} />

            <div className="card">
                {activeTab === 'jobs' && <JobsList services={services} customers={customers} technicians={technicians} />}
                {activeTab === 'technicians' && <TechnicianList technicians={technicians} />}
            </div>

            {isAddTechnicianModalOpen && (
                <AddTechnicianModal
                    onClose={() => setIsAddTechnicianModalOpen(false)}
                    onAddTechnician={handleAddTech}
                    inventory={inventory}
                />
            )}
            {isCreateJobModalOpen && (
                <CreateJobModal
                    onClose={() => setIsCreateJobModalOpen(false)}
                    onCreateJob={handleCreateNewJob}
                    customers={customers}
                    technicians={technicians}
                />
            )}
        </>
    );
};

const JobsList = ({ services, customers, technicians }) => (
    <table className="transactions-table">
        <thead>
            <tr>
                <th>Job ID</th>
                <th>Customer</th>
                <th>Service Type</th>
                <th>Scheduled Date</th>
                <th>Assigned To</th>
                <th>Status</th>
            </tr>
        </thead>
        <tbody>
            {services.map(job => (
                <tr key={job.id}>
                    <td>{job.id}</td>
                    <td>{customers.find(c => c.id === job.customerId)?.name || 'N/A'}</td>
                    <td>{job.type}</td>
                    <td>{new Date(job.scheduledDate).toLocaleDateString()}</td>
                    <td>{technicians.find(t => t.id === job.assignedTo)?.name || 'Unassigned'}</td>
                    <td><span className={`status status-${job.status.replace(/\s+/g, '-').toLowerCase()}`}>{job.status}</span></td>
                </tr>
            ))}
        </tbody>
    </table>
);

const TechnicianList = ({ technicians }) => (
    <table className="transactions-table">
        <thead>
            <tr>
                <th>Name</th>
                <th>Phone</th>
                <th>Email</th>
                <th>Specialization</th>
                <th>Status</th>
            </tr>
        </thead>
        <tbody>
            {technicians.map(tech => (
                <tr key={tech.id}>
                    <td>{tech.name}</td>
                    <td>{tech.phone}</td>
                    <td>{tech.email}</td>
                    <td>{tech.specialization}</td>
                    <td><span className={`status status-${tech.status.replace(/\s+/g, '-').toLowerCase()}`}>{tech.status}</span></td>
                </tr>
            ))}
        </tbody>
    </table>
);


const ReportsPage = () => {
    const { salesLog, inventory, referralAgents } = useData();
    const [activeTab, setActiveTab] = useState('salesOverview');
    const [dateRange, setDateRange] = useState('all_time');
    const { showNotification } = useContext(NotificationContext);

    const filteredSalesLog = useMemo(() => {
        const now = new Date();
        if (dateRange === 'all_time') return salesLog;

        const days = dateRange === 'last_7_days' ? 7 : 30;
        const startDate = new Date(now.setDate(now.getDate() - days));

        return salesLog.filter(sale => new Date(sale.saleDate) >= startDate);
    }, [salesLog, dateRange]);

    const handleExport = (data, filename) => {
        if (data && data.length > 0) {
            exportToCsv(filename, data);
            showNotification('success', 'Report download started.');
        } else {
            showNotification('info', 'There is no data to export for this period.');
        }
    };

    const TABS = [
        { id: 'salesOverview', label: 'Sales Overview', icon: 'trending-up' },
        { id: 'productPerformance', label: 'Product Performance', icon: 'package' },
        { id: 'agentPerformance', label: 'Agent Performance', icon: 'award' },
    ];

    const renderActiveReport = () => {
        switch (activeTab) {
            case 'salesOverview':
                return <SalesOverviewReport salesData={filteredSalesLog} onExport={handleExport} />;
            case 'productPerformance':
                return <ProductPerformanceReport salesData={filteredSalesLog} inventory={inventory} onExport={handleExport} />;
            case 'agentPerformance':
                return <AgentPerformanceReport salesData={filteredSalesLog} agents={referralAgents} onExport={handleExport} />;
            default:
                return null;
        }
    };

    return (
        <div>
            <div className="dashboard-header">
                <div>
                    <h1>Reports</h1>
                    <p>Analyze and export detailed business performance data.</p>
                </div>
                <div className="header-actions report-filters">
                    <button className={`btn-secondary btn-sm ${dateRange === 'last_7_days' ? 'active' : ''}`} onClick={() => setDateRange('last_7_days')}>Last 7 Days</button>
                    <button className={`btn-secondary btn-sm ${dateRange === 'last_30_days' ? 'active' : ''}`} onClick={() => setDateRange('last_30_days')}>Last 30 Days</button>
                    <button className={`btn-secondary btn-sm ${dateRange === 'all_time' ? 'active' : ''}`} onClick={() => setDateRange('all_time')}>All Time</button>
                </div>
            </div>

            <Tabs tabs={TABS} activeTab={activeTab} onTabClick={setActiveTab} />
            {renderActiveReport()}
        </div>
    );
};

const SalesOverviewReport = ({ salesData, onExport }) => {
    const chartRef = useRef(null);

    const reportStats = useMemo(() => {
        const totalRevenue = salesData.reduce((sum, sale) => sum + (sale.sellingPrice * sale.quantitySold * (1 - sale.discount / 100)), 0);
        const totalProfit = salesData.reduce((sum, sale) => sum + sale.totalProfit, 0);
        const totalCommission = salesData.reduce((sum, sale) => sum + sale.referralCommission, 0);
        const totalSales = salesData.length;
        return { totalRevenue, totalProfit, totalCommission, totalSales };
    }, [salesData]);

    const chartData = useMemo(() => {
        const salesByDate = salesData.reduce((acc, sale) => {
            const date = new Date(sale.saleDate).toLocaleDateString();
            acc[date] = (acc[date] || 0) + (sale.sellingPrice * sale.quantitySold * (1 - sale.discount / 100));
            return acc;
        }, {});
        const sortedDates = Object.keys(salesByDate).sort((a, b) => new Date(a).getTime() - new Date(b).getTime());
        const labels = sortedDates;
        const data = sortedDates.map(date => salesByDate[date]);
        return { labels, data };
    }, [salesData]);

    useEffect(() => {
        const ctx = chartRef.current?.getContext('2d');
        if (!ctx) return;

        const chart = new Chart(ctx, {
            type: 'bar',
            data: {
                labels: chartData.labels,
                datasets: [{
                    label: 'Revenue (₦)',
                    data: chartData.data,
                    backgroundColor: 'rgba(74, 144, 226, 0.6)',
                    borderColor: 'rgba(74, 144, 226, 1)',
                    borderWidth: 1
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                scales: { y: { beginAtZero: true } },
                plugins: { legend: { display: false } }
            }
        });
        return () => chart.destroy();
    }, [chartData]);


    const handleExportClick = () => {
        const exportData = [{
            ...reportStats,
            period: 'Selected Date Range'
        }];
        onExport(exportData, 'sales-overview-report.csv');
    };

    return (
        <div className="card">
            <div className="report-header">
                <h3>Sales Overview</h3>
                <button className="btn-secondary btn-sm" onClick={handleExportClick}><Icon name="download" /> Export Summary</button>
            </div>

            <div className="kpi-cards" style={{ marginBottom: '2rem' }}>
                <div className="card"><h3>Total Revenue</h3><p>{formatNaira(reportStats.totalRevenue)}</p></div>
                <div className="card"><h3>Total Profit</h3><p>{formatNaira(reportStats.totalProfit)}</p></div>
                <div className="card"><h3>Total Sales</h3><p>{reportStats.totalSales}</p></div>
                <div className="card"><h3>Commissions</h3><p>{formatNaira(reportStats.totalCommission)}</p></div>
            </div>

            <h4>Sales Trend</h4>
            <div className="chart-wrapper" style={{ height: '300px' }}>
                <canvas ref={chartRef}></canvas>
            </div>
        </div>
    );
};

const ProductPerformanceReport = ({ salesData, inventory, onExport }) => {
    const productPerformance = useMemo(() => {
        const performanceMap = new Map();
        inventory.forEach(product => {
            performanceMap.set(product.id, {
                name: product.name,
                category: product.category,
                unitsSold: 0,
                revenue: 0,
                profit: 0
            });
        });
        salesData.forEach(sale => {
            if (performanceMap.has(sale.itemId)) {
                const product = performanceMap.get(sale.itemId);
                product.unitsSold += sale.quantitySold;
                product.revenue += sale.sellingPrice * sale.quantitySold * (1 - sale.discount / 100);
                product.profit += sale.totalProfit;
            }
        });
        return Array.from(performanceMap.values()).sort((a, b) => b.revenue - a.revenue);
    }, [salesData, inventory]);

    const handleExportClick = () => {
        const exportData = productPerformance.map(p => ({
            'Product Name': p.name,
            'Category': p.category,
            'Units Sold': p.unitsSold,
            'Total Revenue': p.revenue,
            'Total Profit': p.profit,
        }));
        onExport(exportData, 'product-performance-report.csv');
    };

    return (
        <div className="card">
            <div className="report-header">
                <h3>Product Performance</h3>
                <button className="btn-secondary btn-sm" onClick={handleExportClick}><Icon name="download" /> Export Report</button>
            </div>
            <table className="transactions-table">
                <thead><tr><th>Product Name</th><th>Category</th><th>Units Sold</th><th>Total Revenue</th><th>Total Profit</th></tr></thead>
                <tbody>
                    {productPerformance.map(p => (
                        <tr key={p.name}>
                            <td>{p.name}</td>
                            <td>{p.category}</td>
                            <td>{p.unitsSold}</td>
                            <td>{formatNaira(p.revenue)}</td>
                            <td>{formatNaira(p.profit)}</td>
                        </tr>
                    ))}
                </tbody>
            </table>
        </div>
    );
};

const AgentPerformanceReport = ({ salesData, agents, onExport }) => {
    const agentPerformance = useMemo(() => {
        const performanceMap = new Map();
        agents.forEach(agent => {
            performanceMap.set(agent.id, {
                ...agent,
                referrals: 0,
                commission: 0,
                referralValue: 0,
            });
        });
        salesData.forEach(sale => {
            if (sale.referrerType === 'agent' && performanceMap.has(sale.referrerId)) {
                const agent = performanceMap.get(sale.referrerId);
                agent.referrals += 1;
                agent.commission += sale.referralCommission;
                agent.referralValue += sale.sellingPrice * sale.quantitySold * (1 - sale.discount / 100);
            }
        });
        return Array.from(performanceMap.values()).sort((a, b) => b.commission - a.commission);
    }, [salesData, agents]);

    const handleExportClick = () => {
        const exportData = agentPerformance.map(a => ({
            'Agent Name': a.name,
            'Phone': a.phone,
            'Email': a.email,
            'Referrals': a.referrals,
            'Total Referral Value': a.referralValue,
            'Commission Earned': a.commission,
        }));
        onExport(exportData, 'agent-performance-report.csv');
    };

    return (
        <div className="card">
            <div className="report-header">
                <h3>Agent Performance</h3>
                <button className="btn-secondary btn-sm" onClick={handleExportClick}><Icon name="download" /> Export Report</button>
            </div>
            <table className="transactions-table">
                <thead><tr><th>Agent Name</th><th>Phone</th><th>Referrals</th><th>Total Referral Value</th><th>Commission Earned</th></tr></thead>
                <tbody>
                    {agentPerformance.map(a => (
                        <tr key={a.id}>
                            <td>{a.name}</td>
                            <td>{a.phone}</td>
                            <td>{a.referrals}</td>
                            <td>{formatNaira(a.referralValue)}</td>
                            <td>{formatNaira(a.commission)}</td>
                        </tr>
                    ))}
                </tbody>
            </table>
        </div>
    );
};


const HelpAndSupportPage = () => {
    const [activeSection, setActiveSection] = useState('getting-started');

    const faqData = {
        'getting-started': [
            {
                question: 'How do I log in to the system?',
                answer: 'Use your assigned username and password. Default admin credentials are username: "admin", password: "password123". Contact your system administrator if you need access.'
            },
            {
                question: 'What are the different user roles?',
                answer: 'There are two main roles: Admin (full access to all features) and Sales Rep (access to sales, customers, and marketing features).'
            },
            {
                question: 'How do I navigate between different sections?',
                answer: 'Use the sidebar menu on the left to navigate between Dashboard, Inventory, Sales, Customers, Marketing, Services, Reports, and Settings.'
            }
        ],
        'inventory': [
            {
                question: 'How do I add a new product to inventory?',
                answer: '1. Go to the Inventory page\n2. Click the "Add Product" button\n3. Fill in product details (name, SKU, category, prices, etc.)\n4. Click "Add Product" to save'
            },
            {
                question: 'How do I restock inventory?',
                answer: '1. Navigate to Inventory\n2. Find the product using category/subcategory filters\n3. Click the restock icon (plus-square)\n4. Enter the quantity to add\n5. Click "Restock"'
            },
            {
                question: 'How do I record a stock invoice from a supplier?',
                answer: '1. Click "Record Stock Invoice" on the Inventory page\n2. Select the supplier\n3. Choose category, subcategory, and product\n4. Enter quantity and quality grade\n5. Review the total cost and submit'
            },
            {
                question: 'What is the difference between categories and subcategories?',
                answer: 'Categories are broad product groups (e.g., Panels, Security, Lighting). Subcategories are more specific classifications within each category (e.g., under Panels: Monocrystalline, Polycrystalline).'
            }
        ],
        'sales': [
            {
                question: 'How do I record a sale?',
                answer: '1. Click "Record Sale" from the Dashboard or Sales page\n2. Select category, subcategory, and product\n3. Choose customer and sales rep\n4. Add referrer information if applicable\n5. Enter quantity and any discount\n6. Click "Record Sale"'
            },
            {
                question: 'How do referral commissions work?',
                answer: 'Customers earn 1% commission on all referrals. Agents earn 2% on high-value items (Panels, Inverters, Batteries, Security, Lighting) and 1% on other categories.'
            },
            {
                question: 'Can I apply discounts to sales?',
                answer: 'Yes, when recording a sale, you can enter a discount percentage (0-100%). The system will automatically calculate the final price.'
            }
        ],
        'customers': [
            {
                question: 'How do I add a new customer?',
                answer: '1. Go to the Customers page\n2. Click "Add Customer"\n3. Enter customer details (name, email, phone, address, type)\n4. Click "Add Customer"'
            },
            {
                question: 'How do I view customer history?',
                answer: 'Click the eye icon next to any customer to view their complete history including sales, invoices, and interaction logs.'
            },
            {
                question: 'How do I add interaction logs?',
                answer: 'In the customer details modal, go to the "Interaction Log" tab, type your log message, select the type (Log or Follow-up), and click "Add".'
            }
        ],
        'reports': [
            {
                question: 'How do I generate reports?',
                answer: '1. Navigate to the Reports page\n2. Select the date range (Last 7 Days, Last 30 Days, or All Time)\n3. Choose the report type (Sales Overview, Product Performance, or Agent Performance)\n4. Click "Export Report" to download as CSV'
            },
            {
                question: 'What data is included in reports?',
                answer: 'Sales Overview: revenue, profit, commissions\nProduct Performance: units sold, revenue, profit by product\nAgent Performance: referrals, referral value, and commissions earned'
            }
        ],
        'settings': [
            {
                question: 'How do I import data?',
                answer: 'Go to Settings, choose the data type (Inventory or Customers), download the CSV template to see the required format, prepare your CSV file, and upload it.'
            },
            {
                question: 'How do I reset the application data?',
                answer: 'In Settings, scroll to the Danger Zone and click "Reset Application Data". Warning: This will delete all current data and restore demo data.'
            }
        ]
    };

    const sections = [
        { id: 'getting-started', label: 'Getting Started', icon: 'info' },
        { id: 'inventory', label: 'Inventory', icon: 'package' },
        { id: 'sales', label: 'Sales', icon: 'shopping-cart' },
        { id: 'customers', label: 'Customers', icon: 'users' },
        { id: 'reports', label: 'Reports', icon: 'file-text' },
        { id: 'settings', label: 'Settings', icon: 'settings' }
    ];

    return (
        <div>
            <PageHeader
                title="Help & Support"
                description="Frequently asked questions and guides for using the dashboard."
            />

            <div style={{ display: 'flex', gap: '2rem' }}>
                <div style={{ flexBasis: '250px', flexShrink: 0 }}>
                    <div className="card">
                        <h3>Topics</h3>
                        <ul style={{ listStyle: 'none', padding: 0 }}>
                            {sections.map(section => (
                                <li key={section.id}>
                                    <button
                                        onClick={() => setActiveSection(section.id)}
                                        style={{
                                            width: '100%',
                                            padding: '0.75rem',
                                            background: activeSection === section.id ? 'var(--primary-color)' : 'transparent',
                                            color: activeSection === section.id ? 'white' : 'inherit',
                                            border: 'none',
                                            borderRadius: '8px',
                                            cursor: 'pointer',
                                            textAlign: 'left',
                                            display: 'flex',
                                            alignItems: 'center',
                                            gap: '0.5rem',
                                            marginBottom: '0.5rem',
                                            fontSize: '0.95rem'
                                        }}
                                    >
                                        <Icon name={section.icon} size={18} />
                                        {section.label}
                                    </button>
                                </li>
                            ))}
                        </ul>
                    </div>
                </div>

                <div style={{ flex: 1 }}>
                    <div className="card">
                        <h2 style={{ marginBottom: '1.5rem', textTransform: 'capitalize' }}>
                            {sections.find(s => s.id === activeSection)?.label}
                        </h2>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
                            {faqData[activeSection]?.map((faq, index) => (
                                <div key={index} style={{ borderBottom: index < faqData[activeSection].length - 1 ? '1px solid var(--light-bg)' : 'none', paddingBottom: '1.5rem' }}>
                                    <h4 style={{ color: 'var(--primary-color)', marginBottom: '0.75rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                                        <Icon name="help-circle" size={20} />
                                        {faq.question}
                                    </h4>
                                    <p style={{ lineHeight: '1.6', whiteSpace: 'pre-line', color: 'var(--text-secondary)' }}>
                                        {faq.answer}
                                    </p>
                                </div>
                            ))}
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
};

const BusinessSettingsModal = ({ onClose, onSave }) => {
    const [formData, setFormData] = useState({
        name: BUSINESS_INFO.name,
        legalName: BUSINESS_INFO.legalName,
        address: BUSINESS_INFO.address,
        phone: BUSINESS_INFO.phone,
        email: BUSINESS_INFO.email,
        website: BUSINESS_INFO.website,
        taxId: BUSINESS_INFO.taxId,
        registrationNumber: BUSINESS_INFO.registrationNumber,
        bankName: BUSINESS_INFO.bankName,
        accountName: BUSINESS_INFO.accountName,
        accountNumber: BUSINESS_INFO.accountNumber,
        invoicePrefix: BUSINESS_INFO.invoicePrefix,
        invoiceTerms: BUSINESS_INFO.invoiceTerms,
        invoiceNotes: BUSINESS_INFO.invoiceNotes,
    });

    const handleChange = (e) => {
        const { name, value } = e.target;
        setFormData(prev => ({ ...prev, [name]: value }));
    };

    const handleSubmit = (e) => {
        e.preventDefault();
        onSave(formData);
        onClose();
    };

    return (
        <Modal onClose={onClose} title="Business Settings" size="modal-lg">
            <form onSubmit={handleSubmit} className="modal-form">
                <h4 style={{marginTop: 0}}>Company Details</h4>
                <div className="form-group-row">
                    <div className="form-group">
                        <label htmlFor="name">Business Name</label>
                        <input id="name" name="name" value={formData.name} onChange={handleChange} required />
                    </div>
                    <div className="form-group">
                        <label htmlFor="legalName">Legal Name</label>
                        <input id="legalName" name="legalName" value={formData.legalName} onChange={handleChange} required />
                    </div>
                </div>

                <h4>Contact Information</h4>
                <div className="form-group">
                    <label htmlFor="address">Address</label>
                    <input id="address" name="address" value={formData.address} onChange={handleChange} required />
                </div>
                <div className="form-group-row">
                    <div className="form-group">
                        <label htmlFor="phone">Phone</label>
                        <input id="phone" name="phone" value={formData.phone} onChange={handleChange} required />
                    </div>
                    <div className="form-group">
                        <label htmlFor="email">Email</label>
                        <input id="email" name="email" type="email" value={formData.email} onChange={handleChange} required />
                    </div>
                    <div className="form-group">
                        <label htmlFor="website">Website</label>
                        <input id="website" name="website" value={formData.website} onChange={handleChange} />
                    </div>
                </div>

                <h4>Tax & Registration</h4>
                <div className="form-group-row">
                    <div className="form-group">
                        <label htmlFor="taxId">Tax ID</label>
                        <input id="taxId" name="taxId" value={formData.taxId} onChange={handleChange} />
                    </div>
                    <div className="form-group">
                        <label htmlFor="registrationNumber">Registration Number</label>
                        <input id="registrationNumber" name="registrationNumber" value={formData.registrationNumber} onChange={handleChange} />
                    </div>
                </div>

                <h4>Banking Details</h4>
                <div className="form-group">
                    <label htmlFor="bankName">Bank Name</label>
                    <input id="bankName" name="bankName" value={formData.bankName} onChange={handleChange} />
                </div>
                <div className="form-group-row">
                    <div className="form-group">
                        <label htmlFor="accountName">Account Name</label>
                        <input id="accountName" name="accountName" value={formData.accountName} onChange={handleChange} />
                    </div>
                    <div className="form-group">
                        <label htmlFor="accountNumber">Account Number</label>
                        <input id="accountNumber" name="accountNumber" value={formData.accountNumber} onChange={handleChange} />
                    </div>
                </div>

                <h4>Invoice Settings</h4>
                <div className="form-group">
                    <label htmlFor="invoicePrefix">Invoice Prefix</label>
                    <input id="invoicePrefix" name="invoicePrefix" value={formData.invoicePrefix} onChange={handleChange} placeholder="INV" />
                </div>
                <div className="form-group">
                    <label htmlFor="invoiceTerms">Payment Terms</label>
                    <textarea id="invoiceTerms" name="invoiceTerms" value={formData.invoiceTerms} onChange={handleChange} rows={2} />
                </div>
                <div className="form-group">
                    <label htmlFor="invoiceNotes">Invoice Footer Note</label>
                    <textarea id="invoiceNotes" name="invoiceNotes" value={formData.invoiceNotes} onChange={handleChange} rows={2} />
                </div>

                <div className="modal-actions">
                    <button type="button" className="btn-secondary" onClick={onClose}>Cancel</button>
                    <button type="submit" className="btn-primary"><Icon name="save" /> Save Settings</button>
                </div>
            </form>
        </Modal>
    );
};

const ChangePasswordModal = ({ onClose, onSave }) => {
    const { currentUser } = useAuth();
    const { showNotification } = useContext(NotificationContext);
    const [formData, setFormData] = useState({
        currentPassword: '',
        newPassword: '',
        confirmPassword: ''
    });
    const [error, setError] = useState('');

    const handleChange = (e) => {
        const { name, value } = e.target;
        setFormData(prev => ({ ...prev, [name]: value }));
        setError('');
    };

    const handleSubmit = (e) => {
        e.preventDefault();
        
        // Validate current password
        if (formData.currentPassword !== currentUser.password) {
            setError('Current password is incorrect.');
            return;
        }

        // Validate new password
        if (formData.newPassword.length < 6) {
            setError('New password must be at least 6 characters long.');
            return;
        }

        // Validate password confirmation
        if (formData.newPassword !== formData.confirmPassword) {
            setError('New passwords do not match.');
            return;
        }

        // Save new password
        onSave(formData.newPassword);
        showNotification('success', 'Password changed successfully!');
        onClose();
    };

    return (
        <Modal onClose={onClose} title="Change Password">
            <form onSubmit={handleSubmit} className="modal-form">
                <div className="form-group">
                    <label htmlFor="currentPassword">Current Password</label>
                    <input 
                        id="currentPassword" 
                        name="currentPassword" 
                        type="password" 
                        value={formData.currentPassword} 
                        onChange={handleChange} 
                        required 
                        autoFocus
                    />
                </div>
                <div className="form-group">
                    <label htmlFor="newPassword">New Password</label>
                    <input 
                        id="newPassword" 
                        name="newPassword" 
                        type="password" 
                        value={formData.newPassword} 
                        onChange={handleChange} 
                        required
                        minLength={6}
                    />
                    <small style={{color: 'var(--text-secondary)', fontSize: '0.8rem', marginTop: '0.25rem'}}>Minimum 6 characters</small>
                </div>
                <div className="form-group">
                    <label htmlFor="confirmPassword">Confirm New Password</label>
                    <input 
                        id="confirmPassword" 
                        name="confirmPassword" 
                        type="password" 
                        value={formData.confirmPassword} 
                        onChange={handleChange} 
                        required
                    />
                </div>
                {error && <p style={{ color: 'var(--status-error)', fontSize: '0.9rem', marginBottom: '1rem' }}>{error}</p>}
                <div className="modal-actions">
                    <button type="button" className="btn-secondary" onClick={onClose}>Cancel</button>
                    <button type="submit" className="btn-primary"><Icon name="lock" /> Change Password</button>
                </div>
            </form>
        </Modal>
    );
};

const SettingsPage = () => {
    const { showNotification } = useContext(NotificationContext);
    const { currentUser } = useAuth();
    const [isBusinessSettingsOpen, setIsBusinessSettingsOpen] = useState(false);
    const [isPasswordChangeOpen, setIsPasswordChangeOpen] = useState(false);
    const [activeTab, setActiveTab] = useState('business');
    
    const handleSaveBusinessSettings = (newSettings) => {
        try {
            updateBusinessInfo(newSettings);
            localStorage.setItem('nerho-business-info', JSON.stringify(newSettings));
            showNotification('success', 'Business settings updated successfully!');
        } catch (error) {
            showNotification('error', 'Failed to save business settings.');
        }
    };
    
    const handleReset = () => {
        if(window.confirm('Are you sure you want to reset all data to the initial demo state? This action cannot be undone.')) {
            Object.keys(localStorage).forEach(key => {
                if (key.startsWith('nerho-')) {
                    localStorage.removeItem(key);
                }
            });
            showNotification('success', 'Application data has been reset. Please refresh the page.');
            window.location.reload();
        }
    };
    
    const handleFileUpload = (e, dataType) => {
        const file = e.target.files[0];
        if (!file) return;

        const reader = new FileReader();
        reader.onload = (event) => {
            try {
                const csvText = event.target.result;
                const data = parseCSV(csvText);
                if(data.length > 0) {
                     window.localStorage.setItem(`nerho-${dataType}`, JSON.stringify(data));
                     showNotification('success', `${data.length} records for ${dataType} imported successfully. Please refresh.`);
                } else {
                    showNotification('error', 'Could not parse CSV or file is empty.');
                }
            } catch (error) {
                showNotification('error', `Error processing file: ${error.message}`);
            }
        };
        reader.readAsText(file);
    };

    // Enhanced file format support - Template downloads
    const downloadInventoryTemplate = () => {
        const templateData = [
            {
                id: 'PROD001',
                name: 'Solar Panel 400W',
                category: 'Solar Equipment',
                subcategory: 'Panels',
                quantity: 50,
                reorderLevel: 10,
                costPrice: 25000,
                sellingPrice: 35000,
                supplierId: 'SUP001',
                location: 'Warehouse A',
                description: 'High efficiency 400W solar panel',
                barcode: '1234567890123',
                dateAdded: new Date().toISOString().split('T')[0],
                status: 'active'
            }
        ];
        const filename = `inventory-template-${new Date().toISOString().split('T')[0]}.csv`;
        exportToCsv(filename, templateData);
        showNotification('success', 'Inventory template downloaded successfully!');
    };

    const downloadCustomerTemplate = () => {
        const templateData = [
            {
                id: 'CUST001',
                name: 'John Doe',
                email: 'john.doe@example.com',
                phone: '+234 812 345 6789',
                address: '123 Main Street, Lagos',
                dateAdded: new Date().toISOString().split('T')[0],
                type: 'individual',
                company: '',
                taxId: '',
                notes: 'Preferred customer',
                status: 'active'
            }
        ];
        const filename = `customers-template-${new Date().toISOString().split('T')[0]}.csv`;
        exportToCsv(filename, templateData);
        showNotification('success', 'Customer template downloaded successfully!');
    };

    const downloadAllData = () => {
        const allData = {
            inventory: inventory,
            customers: customers,
            sales: salesLog,
            invoices: invoices,
            stockInvoices: stockInvoices,
            technicians: technicians,
            services: services,
            suppliers: suppliers,
            salesReps: salesReps,
            referralAgents: referralAgents,
            productLedger: productLedger,
            customerLogs: customerLogs,
            returns: returns,
            businessInfo: BUSINESS_INFO,
            exportDate: new Date().toISOString()
        };

        const filename = `nerho-complete-backup-${new Date().toISOString().split('T')[0]}.json`;
        const blob = new Blob([JSON.stringify(allData, null, 2)], { type: 'application/json' });
        const link = document.createElement('a');
        link.href = URL.createObjectURL(blob);
        link.setAttribute('download', filename);
        link.style.visibility = 'hidden';
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(link.href);
        showNotification('success', 'Complete backup downloaded successfully!');
    };

    // Enhanced file upload with multiple format support
    const handleEnhancedFileUpload = (e, dataType) => {
        const file = e.target.files[0];
        if (!file) return;

        const reader = new FileReader();
        const fileExtension = file.name.split('.').pop()?.toLowerCase();

        reader.onload = (event) => {
            try {
                const fileContent = event.target.result;
                let data = [];

                // Handle complete backup restoration
                if (dataType === 'complete') {
                    if (fileExtension !== 'json') {
                        throw new Error('Complete backup restoration only supports JSON files.');
                    }
                    
                    const backupData = JSON.parse(fileContent);
                    
                    // Validate backup structure
                    if (!backupData.businessInfo || !backupData.exportDate) {
                        throw new Error('Invalid backup file format.');
                    }
                    
                    // Restore all data sections
                    const restorePromises = [];
                    Object.keys(backupData).forEach(key => {
                        if (key !== 'businessInfo' && key !== 'exportDate' && Array.isArray(backupData[key])) {
                            localStorage.setItem(`nerho-${key}`, JSON.stringify(backupData[key]));
                            restorePromises.push(`${key}: ${backupData[key].length} records`);
                        }
                    });
                    
                    // Update business info
                    if (backupData.businessInfo) {
                        // This would update the business configuration
                        // For now, we'll show a notification
                    }
                    
                    showNotification('success', `Complete backup restored! ${restorePromises.join(', ')}. Please refresh the page.`);
                    return;
                }

                // Support multiple file formats for regular data imports
                if (fileExtension === 'csv') {
                    data = parseCSV(fileContent);
                } else if (fileExtension === 'json') {
                    const jsonData = JSON.parse(fileContent);
                    // Handle both single object and array
                    if (Array.isArray(jsonData)) {
                        data = jsonData;
                    } else if (jsonData[dataType]) {
                        data = jsonData[dataType];
                    } else {
                        throw new Error('Invalid JSON format for this data type');
                    }
                } else if (fileExtension === 'xml') {
                    // Basic XML parsing - you can enhance this with a proper XML parser
                    const parser = new DOMParser();
                    const xmlDoc = parser.parseFromString(fileContent, 'text/xml');
                    const items = xmlDoc.querySelectorAll('item');
                    items.forEach(item => {
                        const obj = {};
                        item.children.forEach(child => {
                            obj[child.tagName] = child.textContent;
                        });
                        data.push(obj);
                    });
                } else if (fileExtension === 'xlsx' || fileExtension === 'xls') {
                    // Excel file support (would require additional library like SheetJS)
                    throw new Error('Excel files require additional library support. Please convert to CSV or JSON.');
                } else {
                    throw new Error('Unsupported file format. Please use CSV, JSON, or XML.');
                }

                if (data.length > 0) {
                    // Data validation and transformation
                    const validatedData = data.map(item => {
                        // Ensure required fields exist and add defaults
                        if (!item.id) item.id = `${dataType.toUpperCase()}${Date.now()}${Math.random().toString(36).substr(2, 5)}`;
                        if (!item.dateAdded) item.dateAdded = new Date().toISOString().split('T')[0];
                        if (!item.status) item.status = 'active';
                        return item;
                    });

                    // Merge with existing data (avoid duplicates)
                    const existingData = JSON.parse(localStorage.getItem(`nerho-${dataType}`) || '[]');
                    const mergedData = [...existingData];
                    
                    validatedData.forEach(newItem => {
                        const exists = existingData.find(existing => existing.id === newItem.id);
                        if (!exists) {
                            mergedData.push(newItem);
                        }
                    });

                    localStorage.setItem(`nerho-${dataType}`, JSON.stringify(mergedData));
                    showNotification('success', `${validatedData.length} ${dataType} records imported successfully! Total records: ${mergedData.length}. Please refresh.`);
                } else {
                    showNotification('error', 'File is empty or contains no valid data.');
                }
            } catch (error) {
                showNotification('error', `Error processing file: ${error.message}`);
            }
        };

        // Read file based on type
        if (fileExtension === 'json') {
            reader.readAsText(file);
        } else if (fileExtension === 'xml') {
            reader.readAsText(file);
        } else {
            reader.readAsText(file); // Default for CSV and other text formats
        }

        // Reset file input
        e.target.value = '';
    };

    // Download data in different formats
    const downloadDataAsFormat = (dataType, format) => {
        const data = JSON.parse(localStorage.getItem(`nerho-${dataType}`) || '[]');
        if (data.length === 0) {
            showNotification('error', `No ${dataType} data found to export.`);
            return;
        }

        const timestamp = new Date().toISOString().split('T')[0];
        const baseFilename = `${dataType}-export-${timestamp}`;

        if (format === 'csv') {
            exportToCsv(`${baseFilename}.csv`, data);
        } else if (format === 'json') {
            const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
            const link = document.createElement('a');
            link.href = URL.createObjectURL(blob);
            link.setAttribute('download', `${baseFilename}.json`);
            link.style.visibility = 'hidden';
            document.body.appendChild(link);
            link.click();
            document.body.removeChild(link);
            URL.revokeObjectURL(link.href);
        } else if (format === 'xml') {
            const xmlData = generateXML(data);
            const blob = new Blob([xmlData], { type: 'application/xml' });
            const link = document.createElement('a');
            link.href = URL.createObjectURL(blob);
            link.setAttribute('download', `${baseFilename}.xml`);
            link.style.visibility = 'hidden';
            document.body.appendChild(link);
            link.click();
            document.body.removeChild(link);
            URL.revokeObjectURL(link.href);
        }

        showNotification('success', `${dataType} data exported as ${format.toUpperCase()}.`);
    };

    // Generate XML from data
    const generateXML = (data) => {
        const xmlItems = data.map(item => {
            const properties = Object.entries(item).map(([key, value]) => 
                `    <${key}>${value}</${key}>`
            ).join('\n');
            return `  <item>\n${properties}\n  </item>`;
        }).join('\n');
        
        return `<?xml version="1.0" encoding="UTF-8"?>\n<data>\n${xmlItems}\n</data>`;
    };

    const handleChangePassword = (newPassword) => {
        const storedUsers = JSON.parse(localStorage.getItem('nerho-users') || JSON.stringify(mockUsers));
        const updatedUsers = storedUsers.map(u => 
            u.id === currentUser.id ? { ...u, password: newPassword } : u
        );
        localStorage.setItem('nerho-users', JSON.stringify(updatedUsers));
        
        // Update current user in session
        const updatedCurrentUser = { ...currentUser, password: newPassword };
        localStorage.setItem('nerho-currentUser', JSON.stringify(updatedCurrentUser));
    };

    const TABS = [
        { id: 'business', label: 'Business Info', icon: 'briefcase' },
        { id: 'security', label: 'Security', icon: 'lock' },
        { id: 'data', label: 'Data Management', icon: 'database' },
    ];

    return (
         <>
            <PageHeader
                title="Settings"
                description="Manage business information and application data."
            />
            
            <Tabs tabs={TABS} activeTab={activeTab} onTabClick={setActiveTab} />

            {activeTab === 'business' && (
                <div className="card">
                    <div className="settings-section">
                        <div>
                            <h3>Business Configuration</h3>
                            <p>Configure your company information, branding, and invoice settings.</p>
                            <div style={{marginTop: '1rem', padding: '1rem', background: 'var(--light-bg)', borderRadius: '8px'}}>
                                <strong>Current Business Name:</strong> {BUSINESS_INFO.name}<br/>
                                <strong>Email:</strong> {BUSINESS_INFO.email}<br/>
                                <strong>Phone:</strong> {BUSINESS_INFO.phone}
                            </div>
                        </div>
                        <button className="btn-primary" onClick={() => setIsBusinessSettingsOpen(true)}>
                            <Icon name="edit" /> Edit Business Settings
                        </button>
                    </div>
                </div>
            )}

            {activeTab === 'security' && (
                <div className="card">
                    <div className="settings-section">
                        <div>
                            <h3>Password & Security</h3>
                            <p>Manage your account password and security settings.</p>
                            <div style={{marginTop: '1rem', padding: '1rem', background: 'var(--light-bg)', borderRadius: '8px'}}>
                                <strong>Username:</strong> {currentUser.username}<br/>
                                <strong>Role:</strong> {currentUser.role}<br/>
                                <strong>Last Password Change:</strong> Never (or tracking not implemented)
                            </div>
                        </div>
                        <button className="btn-primary" onClick={() => setIsPasswordChangeOpen(true)}>
                            <Icon name="lock" /> Change Password
                        </button>
                    </div>
                    <div style={{marginTop: '2rem', padding: '1rem', background: '#fff3cd', borderRadius: '8px', border: '1px solid #ffc107'}}>
                        <div style={{display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.5rem'}}>
                            <Icon name="alert-triangle" size={20} style={{color: '#856404'}} />
                            <strong style={{color: '#856404'}}>Security Best Practices</strong>
                        </div>
                        <ul style={{margin: '0.5rem 0 0 1.5rem', color: '#856404', fontSize: '0.9rem'}}>
                            <li>Use a strong password with at least 8 characters</li>
                            <li>Include numbers, symbols, and mixed case letters</li>
                            <li>Change your password regularly</li>
                            <li>Never share your password with anyone</li>
                        </ul>
                    </div>
                </div>
            )}

            {activeTab === 'data' && (
                <>
                    {/* Data Import Section */}
                    <div className="card">
                        <h3>Import Data</h3>
                        <p>Upload your business data in multiple formats. Download templates to see the required structure.</p>
                        
                        <div className="settings-grid">
                            <div className="import-card">
                                <h4>Inventory</h4>
                                <p>Columns: id, name, category, subcategory, quantity, reorderLevel, costPrice, sellingPrice, etc.</p>
                                <div className="import-actions">
                                    <div className="file-upload-area">
                                        <input 
                                            type="file" 
                                            accept=".csv,.json,.xml,.xlsx,.xls" 
                                            onChange={(e) => handleEnhancedFileUpload(e, 'inventory')} 
                                            className="file-input"
                                        />
                                        <label className="file-label">
                                            <Icon name="upload" size={16} />
                                            Choose File (.csv, .json, .xml)
                                        </label>
                                    </div>
                                    <button className="btn-secondary" onClick={downloadInventoryTemplate}>
                                        <Icon name="download" size={16} />
                                        Download Template
                                    </button>
                                    <div className="format-buttons">
                                        <button 
                                            className="btn-outline btn-sm" 
                                            onClick={() => downloadDataAsFormat('inventory', 'csv')}
                                        >
                                            Export CSV
                                        </button>
                                        <button 
                                            className="btn-outline btn-sm" 
                                            onClick={() => downloadDataAsFormat('inventory', 'json')}
                                        >
                                            Export JSON
                                        </button>
                                        <button 
                                            className="btn-outline btn-sm" 
                                            onClick={() => downloadDataAsFormat('inventory', 'xml')}
                                        >
                                            Export XML
                                        </button>
                                    </div>
                                </div>
                            </div>
                            
                            <div className="import-card">
                                <h4>Customers</h4>
                                <p>Columns: id, name, email, phone, address, dateAdded, type.</p>
                                <div className="import-actions">
                                    <div className="file-upload-area">
                                        <input 
                                            type="file" 
                                            accept=".csv,.json,.xml,.xlsx,.xls" 
                                            onChange={(e) => handleEnhancedFileUpload(e, 'customers')} 
                                            className="file-input"
                                        />
                                        <label className="file-label">
                                            <Icon name="upload" size={16} />
                                            Choose File (.csv, .json, .xml)
                                        </label>
                                    </div>
                                    <button className="btn-secondary" onClick={downloadCustomerTemplate}>
                                        <Icon name="download" size={16} />
                                        Download Template
                                    </button>
                                    <div className="format-buttons">
                                        <button 
                                            className="btn-outline btn-sm" 
                                            onClick={() => downloadDataAsFormat('customers', 'csv')}
                                        >
                                            Export CSV
                                        </button>
                                        <button 
                                            className="btn-outline btn-sm" 
                                            onClick={() => downloadDataAsFormat('customers', 'json')}
                                        >
                                            Export JSON
                                        </button>
                                        <button 
                                            className="btn-outline btn-sm" 
                                            onClick={() => downloadDataAsFormat('customers', 'xml')}
                                        >
                                            Export XML
                                        </button>
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>

                    {/* Bulk Data Management */}
                    <div className="card" style={{marginTop: '2rem'}}>
                        <h3>Bulk Data Management</h3>
                        <p>Export all data or import complete business data from backup files.</p>
                        
                        <div className="bulk-actions">
                            <button className="btn-primary" onClick={downloadAllData}>
                                <Icon name="download-cloud" size={16} />
                                Download Complete Backup
                            </button>
                            
                            <div className="restore-section">
                                <h4>Restore from Backup</h4>
                                <div className="file-upload-area">
                                    <input 
                                        type="file" 
                                        accept=".json,.zip" 
                                        onChange={(e) => {
                                            const file = e.target.files[0];
                                            if (file && file.name.endsWith('.json')) {
                                                handleEnhancedFileUpload(e, 'complete'); // This will be handled specially
                                            } else {
                                                showNotification('error', 'Please select a valid backup JSON file.');
                                            }
                                        }} 
                                        className="file-input"
                                    />
                                    <label className="file-label">
                                        <Icon name="upload-cloud" size={16} />
                                        Restore Complete Backup (.json)
                                    </label>
                                </div>
                            </div>
                        </div>
                    </div>

                    {/* Data Statistics */}
                    <div className="card" style={{marginTop: '2rem'}}>
                        <h3>Data Statistics</h3>
                        <div className="stats-grid">
                            <div className="stat-item">
                                <h4>{inventory.length}</h4>
                                <p>Inventory Items</p>
                            </div>
                            <div className="stat-item">
                                <h4>{customers.length}</h4>
                                <p>Customers</p>
                            </div>
                            <div className="stat-item">
                                <h4>{salesLog.length}</h4>
                                <p>Sales Records</p>
                            </div>
                            <div className="stat-item">
                                <h4>{invoices.length}</h4>
                                <p>Invoices</p>
                            </div>
                        </div>
                    </div>

                    {/* Danger Zone */}
                    <div className="card" style={{borderColor: 'var(--status-error)', marginTop: '2rem'}}>
                        <h3>Danger Zone</h3>
                        <p>Reset all application data to the original demo state. All your current data will be lost.</p>
                        <div className="danger-actions">
                            <button className="btn-primary" onClick={handleReset} style={{backgroundColor: 'var(--status-error)'}}>
                                <Icon name="alert-triangle" size={16} />
                                Reset Application Data
                            </button>
                            <small style={{marginTop: '0.5rem', display: 'block', color: 'var(--text-secondary)'}}>
                                This action cannot be undone. Make sure to backup your data first.
                            </small>
                        </div>
                    </div>
                </>
            )}

            {isBusinessSettingsOpen && (
                <BusinessSettingsModal
                    onClose={() => setIsBusinessSettingsOpen(false)}
                    onSave={handleSaveBusinessSettings}
                />
            )}
            {isPasswordChangeOpen && (
                <ChangePasswordModal
                    onClose={() => setIsPasswordChangeOpen(false)}
                    onSave={handleChangePassword}
                />
            )}
        </>
    );
};

const PrintOptionsModal = ({ invoice, customer, onClose, onPrint, onEmail, onSMS }) => {
    const [printerType, setPrinterType] = useState('regular');
    const [deliveryMethod, setDeliveryMethod] = useState('print');

    const handleConfirm = () => {
        if (deliveryMethod === 'print') {
            onPrint(printerType);
        } else if (deliveryMethod === 'email') {
            onEmail();
        } else if (deliveryMethod === 'sms') {
            onSMS();
        }
        onClose();
    };

    return (
        <Modal onClose={onClose} title="Invoice Delivery Options" size="modal-lg">
            <div className="print-options-container">
                <h4 style={{marginBottom: '1rem'}}>Select Delivery Method</h4>
                <div className="delivery-method-tabs">
                    <button 
                        className={`delivery-tab ${deliveryMethod === 'print' ? 'active' : ''}`}
                        onClick={() => setDeliveryMethod('print')}
                    >
                        <Icon name="printer" size={20} />
                        Print
                    </button>
                    <button 
                        className={`delivery-tab ${deliveryMethod === 'email' ? 'active' : ''}`}
                        onClick={() => setDeliveryMethod('email')}
                    >
                        <Icon name="mail" size={20} />
                        Email
                    </button>
                    <button 
                        className={`delivery-tab ${deliveryMethod === 'sms' ? 'active' : ''}`}
                        onClick={() => setDeliveryMethod('sms')}
                    >
                        <Icon name="message-circle" size={20} />
                        SMS
                    </button>
                </div>

                {deliveryMethod === 'print' && (
                    <div style={{marginTop: '1.5rem'}}>
                        <h4 style={{marginBottom: '1rem'}}>Select Printer Type</h4>
                        <div className="printer-type-options">
                            <div 
                                className={`printer-option ${printerType === 'regular' ? 'active' : ''}`}
                                onClick={() => setPrinterType('regular')}
                            >
                                <Icon name="printer" size={32} />
                                <h5>Regular Printer</h5>
                                <p>A4/Letter size paper</p>
                                <small>Professional invoice format</small>
                            </div>
                            <div 
                                className={`printer-option ${printerType === 'pos' ? 'active' : ''}`}
                                onClick={() => setPrinterType('pos')}
                            >
                                <Icon name="file-text" size={32} />
                                <h5>POS Thermal Printer</h5>
                                <p>80mm receipt paper</p>
                                <small>Compact receipt format</small>
                            </div>
                        </div>
                    </div>
                )}

                {deliveryMethod === 'email' && (
                    <div style={{marginTop: '1.5rem', padding: '1.5rem', background: 'var(--light-bg)', borderRadius: '8px'}}>
                        <div style={{display: 'flex', alignItems: 'center', gap: '0.75rem', marginBottom: '0.75rem'}}>
                            <Icon name="mail" size={24} />
                            <h5>Email Invoice</h5>
                        </div>
                        <p style={{marginBottom: '0.5rem'}}><strong>To:</strong> {customer.email}</p>
                        <p style={{marginBottom: '0.5rem'}}><strong>Subject:</strong> Invoice {invoice.id} from {BUSINESS_INFO.name}</p>
                        <p style={{color: 'var(--text-secondary)', fontSize: '0.9rem'}}>Invoice will be sent as PDF attachment with payment details.</p>
                    </div>
                )}

                {deliveryMethod === 'sms' && (
                    <div style={{marginTop: '1.5rem', padding: '1.5rem', background: 'var(--light-bg)', borderRadius: '8px'}}>
                        <div style={{display: 'flex', alignItems: 'center', gap: '0.75rem', marginBottom: '0.75rem'}}>
                            <Icon name="message-circle" size={24} />
                            <h5>Send via SMS</h5>
                        </div>
                        <p style={{marginBottom: '0.5rem'}}><strong>To:</strong> {customer.phone}</p>
                        <p style={{marginBottom: '0.75rem', color: 'var(--text-secondary)', fontSize: '0.9rem'}}>Preview message:</p>
                        <div style={{padding: '1rem', background: 'white', borderRadius: '6px', fontSize: '0.85rem', lineHeight: '1.5'}}>
                            Invoice {invoice.id}<br/>
                            Amount: {formatNaira(invoice.amount)}<br/>
                            Due: {new Date(invoice.dueDate).toLocaleDateString()}<br/>
                            Pay to: {BUSINESS_INFO.accountName} - {BUSINESS_INFO.accountNumber}<br/>
                            Thank you! - {BUSINESS_INFO.name}
                        </div>
                    </div>
                )}

                <div className="modal-actions" style={{marginTop: '1.5rem'}}>
                    <button type="button" className="btn-secondary" onClick={onClose}>Cancel</button>
                    <button type="button" className="btn-primary" onClick={handleConfirm}>
                        {deliveryMethod === 'print' && <><Icon name="printer" /> Print Invoice</>}
                        {deliveryMethod === 'email' && <><Icon name="mail" /> Send Email</>}
                        {deliveryMethod === 'sms' && <><Icon name="message-circle" /> Send SMS</>}
                    </button>
                </div>
            </div>
        </Modal>
    );
};

const InvoiceTemplateRegular = ({ invoice, customer }) => {
    const subtotal = invoice.items.reduce((acc, item) => acc + (item.qty * item.price), 0);
    const totalDiscount = invoice.items.reduce((acc, item) => acc + (item.qty * item.price * (item.discount / 100)), 0);
    
    return (
        <div className="invoice-print-container invoice-regular">
            <div className="invoice-template">
                <div className="invoice-header">
                    <div className="invoice-header-left">
                        <h2>{BUSINESS_INFO.name}</h2>
                        <div>{BUSINESS_INFO.address}</div>
                        <div>{BUSINESS_INFO.email} | {BUSINESS_INFO.phone}</div>
                        {BUSINESS_INFO.website && <div>{BUSINESS_INFO.website}</div>}
                        {BUSINESS_INFO.taxId && <div>Tax ID: {BUSINESS_INFO.taxId}</div>}
                    </div>
                    <div className="invoice-header-right">
                        <div><strong>Invoice #:</strong> {invoice.id}</div>
                        <div><strong>Issued:</strong> {new Date(invoice.issueDate).toLocaleDateString()}</div>
                        <div><strong>Due:</strong> {new Date(invoice.dueDate).toLocaleDateString()}</div>
                        <div><strong>Status:</strong> <span style={{textTransform: 'capitalize'}}>{invoice.status}</span></div>
                    </div>
                </div>

                <div className="invoice-details">
                    <div className="invoice-details-left">
                        <strong>Bill To:</strong><br />
                        {customer.name}<br />
                        {customer.address}<br />
                        {customer.email}<br />
                        {customer.phone}
                    </div>
                    <div className="invoice-details-right" style={{textAlign: 'right'}}>
                        <strong>Payment Details:</strong><br />
                        Bank: {BUSINESS_INFO.bankName}<br />
                        Account: {BUSINESS_INFO.accountName}<br />
                        Account #: {BUSINESS_INFO.accountNumber}
                    </div>
                </div>

                <table className="invoice-table">
                    <thead>
                        <tr className="heading">
                            <td>Item</td>
                            <td className="align-right">Qty</td>
                            <td className="align-right">Price</td>
                            <td className="align-right">Discount</td>
                            <td className="align-right">Total</td>
                        </tr>
                    </thead>
                    <tbody>
                        {invoice.items.map((item, index) => (
                            <tr className="item" key={index}>
                                <td>{item.name}</td>
                                <td className="align-right">{item.qty}</td>
                                <td className="align-right">{formatNaira(item.price)}</td>
                                <td className="align-right">{item.discount}%</td>
                                <td className="align-right">{formatNaira(item.qty * item.price * (1 - item.discount / 100))}</td>
                            </tr>
                        ))}
                        <tr className="total">
                            <td colSpan="4"></td>
                            <td className="align-right"></td>
                        </tr>
                        <tr className="total">
                            <td></td>
                            <td colSpan="3"><strong>Subtotal</strong></td>
                            <td className="align-right">{formatNaira(subtotal)}</td>
                        </tr>
                        {totalDiscount > 0 && 
                            <tr className="total">
                                <td></td>
                                <td colSpan="3"><strong>Total Discount</strong></td>
                                <td className="align-right">-{formatNaira(totalDiscount)}</td>
                            </tr>
                        }
                         <tr className="total">
                            <td></td>
                            <td colSpan="3"><strong>Total Amount Due</strong></td>
                            <td className="align-right" style={{fontSize: '1.1em', fontWeight: 'bold'}}>{formatNaira(invoice.amount)}</td>
                        </tr>
                    </tbody>
                </table>
                
                <div className="invoice-footer">
                    {BUSINESS_INFO.invoiceTerms && (
                        <div style={{marginTop: '20px', fontSize: '0.85em', color: '#555'}}>
                            <strong>Payment Terms:</strong> {BUSINESS_INFO.invoiceTerms}
                        </div>
                    )}
                    {BUSINESS_INFO.invoiceNotes && (
                        <p style={{marginTop: '15px', textAlign: 'center'}}>{BUSINESS_INFO.invoiceNotes}</p>
                    )}
                    <hr style={{margin: '20px 0', border: 'none', borderTop: '1px solid #ddd'}} />
                    <p style={{textAlign: 'center', fontSize: '0.8em', color: '#777'}}>
                        {BUSINESS_INFO.legalName} | {BUSINESS_INFO.email} | {BUSINESS_INFO.phone}
                        {BUSINESS_INFO.registrationNumber && ` | Reg: ${BUSINESS_INFO.registrationNumber}`}
                    </p>
                </div>
            </div>
        </div>
    );
};

const InvoiceTemplatePOS = ({ invoice, customer }) => {
    const subtotal = invoice.items.reduce((acc, item) => acc + (item.qty * item.price), 0);
    const totalDiscount = invoice.items.reduce((acc, item) => acc + (item.qty * item.price * (item.discount / 100)), 0);
    
    return (
        <div className="invoice-print-container invoice-pos">
            <div className="invoice-receipt">
                <div className="receipt-header">
                    <h2>{BUSINESS_INFO.name}</h2>
                    <div>{BUSINESS_INFO.address}</div>
                    <div>{BUSINESS_INFO.phone}</div>
                    <div>{BUSINESS_INFO.email}</div>
                    {BUSINESS_INFO.taxId && <div>Tax ID: {BUSINESS_INFO.taxId}</div>}
                </div>
                
                <div className="receipt-divider">========================================</div>
                
                <div className="receipt-info">
                    <div className="receipt-row">
                        <span>Invoice:</span>
                        <span>{invoice.id}</span>
                    </div>
                    <div className="receipt-row">
                        <span>Date:</span>
                        <span>{new Date(invoice.issueDate).toLocaleDateString()}</span>
                    </div>
                    <div className="receipt-row">
                        <span>Status:</span>
                        <span>{invoice.status}</span>
                    </div>
                </div>
                
                <div className="receipt-divider">========================================</div>
                
                <div className="receipt-customer">
                    <strong>CUSTOMER:</strong>
                    <div>{customer.name}</div>
                    <div>{customer.phone}</div>
                </div>
                
                <div className="receipt-divider">========================================</div>
                
                <div className="receipt-items">
                    {invoice.items.map((item, index) => (
                        <div key={index} className="receipt-item">
                            <div className="item-name">{item.name}</div>
                            <div className="item-details">
                                <span>{item.qty} x {formatNaira(item.price)}</span>
                                {item.discount > 0 && <span className="item-discount">-{item.discount}%</span>}
                                <span className="item-total">{formatNaira(item.qty * item.price * (1 - item.discount / 100))}</span>
                            </div>
                        </div>
                    ))}
                </div>
                
                <div className="receipt-divider">========================================</div>
                
                <div className="receipt-totals">
                    <div className="receipt-row">
                        <span>Subtotal:</span>
                        <span>{formatNaira(subtotal)}</span>
                    </div>
                    {totalDiscount > 0 && (
                        <div className="receipt-row">
                            <span>Discount:</span>
                            <span>-{formatNaira(totalDiscount)}</span>
                        </div>
                    )}
                    <div className="receipt-row receipt-total">
                        <strong>TOTAL:</strong>
                        <strong>{formatNaira(invoice.amount)}</strong>
                    </div>
                </div>
                
                <div className="receipt-divider">========================================</div>
                
                <div className="receipt-payment">
                    <strong>PAYMENT DETAILS:</strong>
                    <div>Bank: {BUSINESS_INFO.bankName}</div>
                    <div>Account: {BUSINESS_INFO.accountName}</div>
                    <div>Acc #: {BUSINESS_INFO.accountNumber}</div>
                </div>
                
                {BUSINESS_INFO.invoiceTerms && (
                    <>
                        <div className="receipt-divider">========================================</div>
                        <div className="receipt-terms">
                            <small>{BUSINESS_INFO.invoiceTerms}</small>
                        </div>
                    </>
                )}
                
                <div className="receipt-footer">
                    {BUSINESS_INFO.invoiceNotes && <div>{BUSINESS_INFO.invoiceNotes}</div>}
                    <div className="receipt-thanks">Thank you for your business!</div>
                </div>
            </div>
        </div>
    );
};

// --- MAIN APP STRUCTURE ---

const Sidebar = ({ activePage, onNavigate, isCollapsed }) => {
    const { currentUser } = useAuth();
    
    const allNavItems = [
        { id: 'dashboard', label: 'Dashboard', icon: 'home', roles: ['admin', 'salesRep'] },
        { id: 'inventory', label: 'Inventory', icon: 'package', roles: ['admin', 'salesRep'] },
        { id: 'sales', label: 'Sales', icon: 'credit-card', roles: ['admin', 'salesRep'] },
        { id: 'customers', label: 'Customers', icon: 'users', roles: ['admin', 'salesRep'] },
        { id: 'marketing', label: 'Marketing', icon: 'bar-chart-2', roles: ['admin', 'salesRep'] },
        { id: 'services', label: 'Services', icon: 'tool', roles: ['admin'] },
        { id: 'reports', label: 'Reports', icon: 'file-text', roles: ['admin'] },
        { id: 'settings', label: 'Settings', icon: 'settings', roles: ['admin'] },
        { id: 'help', label: 'Help & Support', icon: 'help-circle', roles: ['admin', 'salesRep'] },
    ];
    
    const navItems = allNavItems.filter(item => item.roles.includes(currentUser.role));

    return (
        <aside className="sidebar">
            <div className="sidebar-header">
                <Icon name="box" />
                <h1>{BUSINESS_INFO.name}</h1>
            </div>
            <ul className="sidebar-nav">
                {navItems.map(item => (
                    <li key={item.id} className={`nav-item ${activePage === item.id ? 'active' : ''}`}>
                        <a href="#" onClick={(e) => { e.preventDefault(); onNavigate(item.id); }}>
                            <Icon name={item.icon} />
                            <span>{item.label}</span>
                        </a>
                    </li>
                ))}
            </ul>
            <div className="sidebar-footer">
                <p>&copy; {new Date().getFullYear()} {BUSINESS_INFO.legalName}</p>
            </div>
        </aside>
    );
};

const MainContent = ({ page }) => {
    const renderPage = () => {
        switch (page) {
            case 'dashboard': return <DashboardPage />;
            case 'inventory': return <InventoryPage />;
            case 'sales': return <SalesPage />;
            case 'customers': return <CustomersPage />;
            case 'marketing': return <MarketingPage />;
            case 'services': return <ServicesPage />;
            case 'reports': return <ReportsPage />;
            case 'settings': return <SettingsPage />;
            case 'help': return <HelpAndSupportPage />;
            default: return <h1>Page not found</h1>;
        }
    };
    return <main className="main-content">{renderPage()}</main>;
};

const Header = ({ onToggleSidebar }) => {
    const { date, timeString } = useClock();
    const { currentUser, logout } = useAuth();

    return (
        <header className="main-app-header">
            <div className="header-left-items">
                <button className="sidebar-toggle" onClick={onToggleSidebar} aria-label="Toggle sidebar">
                    <Icon name="menu" />
                </button>
                <div className="clock-display">
                    <span className="clock-time">{timeString}</span>
                    <span className="clock-date">{date}</span>
                </div>
            </div>
            <div className="header-right-items">
                <div className="user-profile">
                    <span className="username">Welcome, {currentUser.name}</span>
                    <button className="btn-secondary btn-sm" onClick={logout}><Icon name="log-out" size={14}/> Logout</button>
                </div>
            </div>
        </header>
    );
};

const App = () => {
    useFeather();
    const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(window.innerWidth < 992);
    const [activePage, setActivePage] = useState('dashboard');
    
    // --- UI HANDLERS ---
    const handleNavigate = (page) => {
        setActivePage(page);
        if (window.innerWidth < 992 && !isSidebarCollapsed) {
            setIsSidebarCollapsed(true);
        }
    };

    const handleToggleSidebar = () => setIsSidebarCollapsed(!isSidebarCollapsed);

    useEffect(() => {
        const handleResize = () => {
            if (window.innerWidth < 992) setIsSidebarCollapsed(true);
        };
        window.addEventListener('resize', handleResize);
        return () => window.removeEventListener('resize', handleResize);
    }, []);

    const appContainerClasses = `app-container ${isSidebarCollapsed ? 'sidebar-collapsed' : ''}`;

    return (
        <div className={appContainerClasses}>
            {!isSidebarCollapsed && window.innerWidth < 992 && <div className="mobile-overlay" onClick={handleToggleSidebar}></div>}
            <Sidebar activePage={activePage} onNavigate={handleNavigate} isCollapsed={isSidebarCollapsed} />
            <div style={{ flexGrow: 1, display: 'flex', flexDirection: 'column' }}>
                <Header onToggleSidebar={handleToggleSidebar} />
                <MainContent page={activePage} />
            </div>
        </div>
    );
};

const LoginPage = ({ onLogin }) => {
    const [username, setUsername] = useState('');
    const [password, setPassword] = useState('');
    const [error, setError] = useState('');
    
    const handleSubmit = (e) => {
        e.preventDefault();
        setError('');
        const user = mockUsers.find(u => u.username === username && u.password === password);
        if (user) {
            onLogin(user);
        } else {
            setError('Invalid username or password.');
        }
    };
    
    return (
        <div className="login-container">
            <div className="login-box">
                <div className="login-header">
                    <Icon name="box" size={32} />
                    <h1>Nerho.com</h1>
                </div>
                <form onSubmit={handleSubmit} className="login-form">
                    <div className="form-group">
                        <label htmlFor="username">Username</label>
                        <input type="text" id="username" value={username} onChange={e => setUsername(e.target.value)} required autoFocus />
                    </div>
                    <div className="form-group">
                        <label htmlFor="password">Password</label>
                        <input type="password" id="password" value={password} onChange={e => setPassword(e.target.value)} required />
                    </div>
                     {error && <p style={{ color: 'var(--status-error)', fontSize: '0.9rem' }}>{error}</p>}
                    <button type="submit" className="btn-primary">Login</button>
                </form>
            </div>
        </div>
    );
};

const AppWrapper = () => {
    const { notifications, showNotification, removeNotification } = useNotifications();
    
    // --- AUTH STATE ---
    const [currentUser, setCurrentUser] = useLocalStorage('nerho-currentUser', null);
    
    // --- DATA STATE ---
    const [inventory, setInventory] = useLocalStorage('nerho-inventory', initialInventory);
    const [suppliers, setSuppliers] = useLocalStorage('nerho-suppliers', initialSuppliers);
    const [stockInvoices, setStockInvoices] = useLocalStorage('nerho-stockInvoices', initialStockInvoices);
    const [salesReps, setSalesReps] = useLocalStorage('nerho-salesReps', initialSalesReps);
    const [referralAgents, setReferralAgents] = useLocalStorage('nerho-referralAgents', initialReferralAgents);
    const [salesLog, setSalesLog] = useLocalStorage('nerho-salesLog', initialSalesLog);
    const [invoices, setInvoices] = useLocalStorage('nerho-invoices', initialInvoices);
    const [returns, setReturns] = useLocalStorage('nerho-returns', initialReturns);
    const [productLedger, setProductLedger] = useLocalStorage('nerho-productLedger', initialProductLedger);
    const [customers, setCustomers] = useLocalStorage('nerho-customers', initialCustomers);
    const [leads, setLeads] = useLocalStorage('nerho-leads', initialLeads);
    const [services, setServices] = useLocalStorage('nerho-services', initialServices);
    const [customerLogs, setCustomerLogs] = useLocalStorage('nerho-customerLogs', initialCustomerLogs);
    const [technicians, setTechnicians] = useLocalStorage('nerho-technicians', initialTechnicians);

    // --- PRINTING STATE ---
    const [printingInvoice, setPrintingInvoice] = useState(null);
    const [printInvoiceOptions, setPrintInvoiceOptions] = useState(null);
    const [printerType, setPrinterType] = useState('regular');

    // --- DATA HANDLERS ---
    const handleAddToLedger = (newEntry) => {
        setProductLedger(prev => [newEntry, ...prev]);
    };

    const handleAddProduct = (newProduct) => {
        setInventory(prev => [...prev, newProduct]);
        handleAddToLedger({
            id: `PL-${Date.now()}`,
            productId: newProduct.id,
            date: new Date().toISOString(),
            eventType: 'Adjustment',
            quantityChange: newProduct.quantity,
            quantityBefore: 0,
            quantityAfter: newProduct.quantity,
            notes: 'Initial stock added manually.'
        });
    };
    const handleUpdateInventory = (updatedProduct) => {
        setInventory(prev => prev.map(p => p.id === updatedProduct.id ? updatedProduct : p));
    };
    const handleDeleteProduct = (productId) => {
        setInventory(prev => prev.filter(p => p.id !== productId));
    };
    const handleAddCustomer = (newCustomer) => {
        setCustomers(prev => [...prev, { ...newCustomer, id: `CUS-${Date.now()}` }]);
    };
    const handleAddLog = (newLog) => {
        setCustomerLogs(prev => [...prev, { ...newLog, id: `LOG-${Date.now()}` }]);
    };
    
    const handleCreateStockInvoice = (newInvoice) => {
        setStockInvoices(prev => [newInvoice, ...prev]);
    };

    const handleAddTechnician = (newTechnician) => {
        setTechnicians(prev => [...prev, { ...newTechnician, id: `TECH-${Date.now()}` }]);
        showNotification('success', `${newTechnician.name} has been added to the team.`);
    };
    
    const handleAddAgent = (agentData) => {
        const newAgent = { ...agentData, id: `AGENT-${Date.now()}` };
        setReferralAgents(prev => [...prev, newAgent]);
        showNotification('success', `${newAgent.name} added as a referral agent.`);
    };

    const handleCreateJob = (newJob) => {
        setServices(prev => [{ ...newJob, id: `JOB-${Date.now()}` }, ...prev]);
        if (newJob.assignedTo) {
            setTechnicians(prev => prev.map(t => t.id === newJob.assignedTo ? { ...t, status: 'On Job' } : t));
        }
        showNotification('success', `New job for ${customers.find(c => c.id === newJob.customerId)?.name} has been created.`);
    };

    const handleRestockProduct = (productId, quantityToAdd, notes = '') => {
        const product = inventory.find(p => p.id === productId);
        if (!product) {
            showNotification('error', 'Product not found for restock.');
            return;
        }

        const updatedProduct = { ...product, quantity: product.quantity + quantityToAdd };
        handleUpdateInventory(updatedProduct);

        handleAddToLedger({
            id: `PL-${Date.now()}`,
            productId: product.id,
            date: new Date().toISOString(),
            eventType: 'Restock',
            quantityChange: quantityToAdd,
            quantityBefore: product.quantity,
            quantityAfter: updatedProduct.quantity,
            notes: notes || `Manual restock of ${quantityToAdd} units.`,
        });
        showNotification('success', `${product.name} restocked successfully!`);
    };

    const handleRecordSale = (saleData) => {
        const { productId, quantity, customerId, salesRepId, discount, referrerType, referrerId } = saleData;

        const product = inventory.find(p => p.id === productId);
        if (!product || product.quantity < quantity) {
            showNotification('error', `Sale could not be recorded. Not enough stock for ${product?.name || 'product'}.`);
            return;
        }

        const preDiscountAmount = product.sellingPrice * quantity;
        const totalAmount = preDiscountAmount * (1 - discount / 100);
        const totalCost = product.costPrice * quantity;
        const totalProfit = totalAmount - totalCost;
        
        const commissionRate = getCommissionRate(referrerType, product.category);
        const referralCommission = preDiscountAmount * commissionRate;

        const newSale = {
            id: `SALE-${Date.now()}`,
            customerId,
            itemId: productId,
            itemName: product.name,
            quantitySold: quantity,
            costPrice: product.costPrice,
            sellingPrice: product.sellingPrice,
            discount,
            saleDate: new Date().toISOString(),
            totalProfit,
            salesRepId,
            referrerType,
            referrerId,
            referralCommission,
        };

        const newInvoice = {
            id: `INV-${Date.now()}`,
            customerId,
            salesRepId,
            issueDate: new Date().toISOString(),
            dueDate: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
            amount: totalAmount,
            status: 'Paid', // Assuming immediate payment for simplicity
            items: [{ name: product.name, qty: quantity, price: product.sellingPrice, discount }],
        };
        
        const updatedProduct = { ...product, quantity: product.quantity - quantity };
        
        const newLedgerEntry = {
            id: `PL-${Date.now()}`,
            productId: product.id,
            date: new Date().toISOString(),
            eventType: 'Sale',
            quantityChange: -quantity,
            quantityBefore: product.quantity,
            quantityAfter: updatedProduct.quantity,
            notes: `Sale #${newSale.id} to ${customers.find(c => c.id === customerId)?.name}`
        };

        setSalesLog(prev => [newSale, ...prev]);
        setInvoices(prev => [newInvoice, ...prev]);
        setInventory(prev => prev.map(p => p.id === productId ? updatedProduct : p));
        setProductLedger(prev => [newLedgerEntry, ...prev]);

        showNotification('success', `Sale of ${quantity}x ${product.name} recorded successfully.`);
    };
    
    const handlePrintInvoice = (invoiceId) => {
        const invoice = invoices.find(i => i.id === invoiceId);
        if (invoice) {
            const customer = customers.find(c => c.id === invoice.customerId);
            setPrintInvoiceOptions({ invoice, customer });
        } else {
            showNotification('error', 'Could not find invoice to print.');
        }
    };

    const handleEmailInvoice = () => {
        const { invoice, customer } = printInvoiceOptions;
        // Simulate email sending - In production, this would call your email API
        // Example: await fetch('/api/send-invoice-email', { method: 'POST', body: JSON.stringify({ invoice, customer }) });
        
        setTimeout(() => {
            showNotification('success', `Invoice ${invoice.id} has been sent to ${customer.email}`);
        }, 500);
        
        // Log the email action
        console.log('Email sent:', {
            to: customer.email,
            subject: `Invoice ${invoice.id} from ${BUSINESS_INFO.name}`,
            invoice: invoice,
            timestamp: new Date().toISOString()
        });
    };

    const handleSMSInvoice = () => {
        const { invoice, customer } = printInvoiceOptions;
        // Simulate SMS sending - In production, this would call your SMS API (e.g., Twilio, Africa's Talking)
        // Example: await fetch('/api/send-invoice-sms', { method: 'POST', body: JSON.stringify({ invoice, customer }) });
        
        const smsMessage = `Invoice ${invoice.id}\nAmount: ${formatNaira(invoice.amount)}\nDue: ${new Date(invoice.dueDate).toLocaleDateString()}\nPay to: ${BUSINESS_INFO.accountName} - ${BUSINESS_INFO.accountNumber}\nThank you! - ${BUSINESS_INFO.name}`;
        
        setTimeout(() => {
            showNotification('success', `Invoice ${invoice.id} details sent via SMS to ${customer.phone}`);
        }, 500);
        
        // Log the SMS action
        console.log('SMS sent:', {
            to: customer.phone,
            message: smsMessage,
            invoice: invoice,
            timestamp: new Date().toISOString()
        });
    };
    
    const handleConfirmPrint = (selectedPrinterType) => {
        setPrinterType(selectedPrinterType);
        setPrintingInvoice(printInvoiceOptions.invoice);
        setPrintInvoiceOptions(null);
    };
    
    useEffect(() => {
        if (printingInvoice) {
            const handleAfterPrint = () => {
                setPrintingInvoice(null);
                 window.removeEventListener('afterprint', handleAfterPrint);
            };
            window.addEventListener('afterprint', handleAfterPrint);
            window.print();
        }
    }, [printingInvoice]);
    
    const authContextValue = {
        currentUser,
        login: (user) => setCurrentUser(user),
        logout: () => setCurrentUser(null),
    };
    
    const dataContextValue = {
        inventory, suppliers, stockInvoices, salesReps, referralAgents, salesLog, invoices, returns, productLedger, customers, leads, services, customerLogs, technicians,
        onAddProduct: handleAddProduct, onUpdateInventory: handleUpdateInventory, onDeleteProduct: handleDeleteProduct, onAddCustomer: handleAddCustomer, onAddLog: handleAddLog, onAddToLedger: handleAddToLedger, onCreateStockInvoice: handleCreateStockInvoice, onRestockProduct: handleRestockProduct, onRecordSale: handleRecordSale, onAddTechnician: handleAddTechnician, onCreateJob: handleCreateJob, onAddAgent: handleAddAgent,
        handlePrintInvoice
    };

    if (printingInvoice) {
        const customer = customers.find(c => c.id === printingInvoice.customerId);
        if (printerType === 'pos') {
            return <InvoiceTemplatePOS invoice={printingInvoice} customer={customer} />;
        }
        return <InvoiceTemplateRegular invoice={printingInvoice} customer={customer} />;
    }

    return (
        <NotificationContext.Provider value={{ showNotification }}>
            <AuthContext.Provider value={authContextValue}>
                {!currentUser ? (
                    <LoginPage onLogin={authContextValue.login} />
                ) : (
                    <DataContext.Provider value={dataContextValue}>
                        <App />
                    </DataContext.Provider>
                )}
            </AuthContext.Provider>
            
            <div className="notification-container">
                {notifications.map(n => (
                    <div key={n.id} className={`toast toast-${n.type}`}>
                        <div className="toast-icon"><Icon name={n.type === 'success' ? 'check-circle' : n.type === 'error' ? 'alert-octagon' : 'info'} /></div>
                        <div className="toast-message">{n.message}</div>
                        <button className="toast-close" onClick={() => removeNotification(n.id)}>&times;</button>
                    </div>
                ))}
            </div>
            
            {printInvoiceOptions && (
                <PrintOptionsModal
                    invoice={printInvoiceOptions.invoice}
                    customer={printInvoiceOptions.customer}
                    onClose={() => setPrintInvoiceOptions(null)}
                    onPrint={handleConfirmPrint}
                    onEmail={handleEmailInvoice}
                    onSMS={handleSMSInvoice}
                />
            )}
        </NotificationContext.Provider>
    );
};

const root = ReactDOM.createRoot(document.getElementById('root'));
root.render(<AppWrapper />);