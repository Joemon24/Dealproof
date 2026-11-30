// Authored examples with fictional delivery details. Not live recognition evidence.
const expected = {
  items: [
    { product_id: "p1", quantity: 2, unit: "strip" },
    { product_id: "p4", quantity: 3, unit: "strip" },
  ],
  customer_name: "Lotus Demo Pharmacy",
  delivery_address: "12 Sample Road, Bengaluru 560001",
  notes: ["Deliver tomorrow morning"],
};
export const demoOrders = [
  {
    language: "en",
    transcript:
      "Customer: Lotus Demo Pharmacy; two strips Dolo 650; three strips Cetirizine 10 mg; Address: 12 Sample Road, Bengaluru 560001; Notes: Deliver tomorrow morning",
    expected,
  },
  {
    language: "hi",
    transcript:
      "ग्राहक: Lotus Demo Pharmacy; दो स्ट्रिप डोलो ६५०; तीन स्ट्रिप सेटिरिज़िन १० mg; पता: 12 Sample Road, Bengaluru 560001; निर्देश: Deliver tomorrow morning",
    expected,
  },
  {
    language: "kn",
    transcript:
      "ಗ್ರಾಹಕ: Lotus Demo Pharmacy; ಡೋಲೋ ೬೫೦, ಎರಡು ಸ್ಟ್ರಿಪ್; ಸೆಟಿರಿಜಿನ್ ೧೦ mg, ಮೂರು ಸ್ಟ್ರಿಪ್; ವಿಳಾಸ: 12 Sample Road, Bengaluru 560001; ಸೂಚನೆ: Deliver tomorrow morning",
    expected,
  },
  {
    language: "hinglish",
    transcript:
      "grahak: Lotus Demo Pharmacy; do strips Dolo 650; teen strips Cetirizine 10 mg; pata: 12 Sample Road, Bengaluru 560001; nirdesh: Deliver tomorrow morning",
    expected,
  },
  {
    language: "kanglish",
    transcript:
      "angadi: Lotus Demo Pharmacy; eradu strips Dolo 650; mooru strips Cetirizine 10 mg; vilasa: 12 Sample Road, Bengaluru 560001; soochane: Deliver tomorrow morning",
    expected,
  },
];
