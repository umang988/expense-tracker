// Run: npm run test:messages
// Every kind of message the app can receive: bank SMS (UPI, cards, ATM, NEFT/IMPS/RTGS, NACH,
// charges, refunds, salary, interest), bank emails (plain and HTML), payment-app notifications
// and receipts, and messages that must NOT become transactions (OTPs, offers, reminders,
// statements, failed/pending payments, requests). Numbers and names are made up.
import { isBankSms, isOwnParty, mentionsDebitCard, parseLenderReceipt, parseMessage } from '../src/services/parser.ts';
import { htmlToText } from '../src/utils/emailText.ts';

/** [label, sender, text, expected subset | null] */
const SMS = [
  // ---------------- SBI
  ['SBI UPI debit (no currency word)', 'AD-SBIUPI', 'Dear UPI user A/C X1234 debited by 250.0 on date 03Dec26 trf to SWIGGY Refno 433712345678. If not u? call 1800111109. -SBI',
    { amount: 250, direction: 'debit', last4: '1234', bank: 'SBI', mode: 'UPI', merchant: 'SWIGGY', category: 'Food & Dining' }],
  ['SBI UPI credit', 'AD-SBIUPI', 'Dear SBI UPI User, ur A/cX1234 credited by Rs500 on 03Dec26 by  (Ref no 433712345679)',
    { amount: 500, direction: 'credit', last4: '1234', bank: 'SBI', mode: 'UPI' }],
  ['SBI transfer debit', 'JD-SBIINB', 'Your A/C XXXXX1234 has a debit by transfer of Rs 1,500.00 on 02/12/26. Avl Bal Rs 10,234.50.-SBI',
    { amount: 1500, direction: 'debit', last4: '1234', balance: 10234.5, balanceKind: 'available' }],
  ['SBI deposit by transfer', 'JD-SBIINB', 'Your A/C XXXXX1234 Credited INR 45,000.00 on 01/12/26 -Deposit by transfer from ACME TECHNOLOGIES PVT LTD. Avl Bal INR 55,234.50-SBI',
    { amount: 45000, direction: 'credit', balance: 55234.5, merchant: 'ACME TECHNOLOGIES PVT LTD' }],
  ['SBI ATM', 'AD-ATMSBI', 'Dear Customer, Rs.2000 withdrawn at SBI ATM S1NW000123 from A/cX1234 on 03Dec26 Transaction Number 1234. Available Balance Rs.8234. If not withdrawn by you, call 1800111109.',
    { amount: 2000, direction: 'debit', mode: 'ATM', category: 'Cash Withdrawal', balance: 8234 }],
  ['SBI NEFT credit', 'JM-SBIINB', 'Dear Customer, INR 25,000.00 credited to your A/c No XX1234 on 03/12/2026 through NEFT with UTR SBIN226337123456 by RAHUL SHARMA, INFO: rent. -SBI',
    { amount: 25000, direction: 'credit', mode: 'NEFT', merchant: 'RAHUL SHARMA' }],
  ['SBI Card spend', 'AD-SBICRD', 'Rs.1,234.00 spent on your SBI Credit Card ending with 5678 at SWIGGY on 03/12/26. Trxn. not done by you? Report at https://sbicard.com/Dispute',
    { amount: 1234, direction: 'debit', last4: '5678', isCreditCard: true, merchant: 'SWIGGY' }],
  ['SBI Card payment received', 'AD-SBICRD', 'We have received payment of Rs.10,000.00 on 03/12/2026 towards your SBI Credit Card ending 5678. Your available limit is Rs.85,000.00.',
    { amount: 10000, direction: 'credit', isCreditCard: true, category: 'Credit Card Bill', excluded: true, balance: 85000 }],
  ['SBI interest', 'JM-SBIINB', 'Dear Customer, your a/c no. XXXXXXXX3456 is credited by Rs.25.00 on 30Nov26 towards interest. -SBI',
    { amount: 25, direction: 'credit', category: 'Interest' }],
  ['SBI salary by IMPS', 'JM-SBIINB', 'Your a/c no. XXXXXXXX1234 is credited by Rs.75,000.00 on 30-11-26 by a/c linked to mobile 9XXXXXX123-SALARY NOV (IMPS Ref no 433712345678).',
    { amount: 75000, direction: 'credit', category: 'Salary', mode: 'IMPS' }],
  ['SBI debit card POS', 'AD-SBIINB', 'Your SBI Debit Card ending 3344 used for Rs 650 at SWIGGY on 07Dec26. Not you? Call 1800111109',
    { amount: 650, direction: 'debit', last4: '3344', isDebitCard: true, isCreditCard: false }],

  // ---------------- HDFC
  ['HDFC UPI sent', 'VM-HDFCBK-S', 'Sent Rs.500.00 From HDFC Bank A/C *1234 To SWIGGY On 03/12/26 Ref 433712345678 Not You? Call 18002586161/SMS BLOCK UPI to 7308080808',
    { amount: 500, direction: 'debit', last4: '1234', bank: 'HDFC Bank', mode: 'UPI', merchant: 'SWIGGY' }],
  ['HDFC UPI received', 'VM-HDFCBK-S', 'Money Received - INR 1,000.00 in your A/c XX1234 on 03-12-26 by A/c linked to VPA rahul@okicici (UPI Ref No 433712345678)',
    { amount: 1000, direction: 'credit', last4: '1234', mode: 'UPI', merchant: 'rahul@okicici' }],
  ['HDFC salary NEFT', 'VM-HDFCBK', 'Update! INR 85,000.00 deposited in HDFC Bank A/c XX1234 on 01-DEC-26 for NEFT Cr-CITI0000001-ACME CORP-SALARY DEC 2026-CITIN26123456789.Avl bal INR 1,02,345.00. Cheque deposits in A/C are subject to clearing',
    { amount: 85000, direction: 'credit', category: 'Salary', mode: 'NEFT', balance: 102345 }],
  ['HDFC IMPS sent', 'VM-HDFCBK', 'IMPS INR 5,000.00 sent from HDFC Bank A/c XX1234 on 03-12-26 To A/c xx9876 Ref-433712345678 Avl Bal:INR 20,000.00 Not you?Call 18002586161',
    { amount: 5000, direction: 'debit', last4: '1234', mode: 'IMPS', balance: 20000 }],
  ['HDFC bank charge', 'VM-HDFCBK', 'Your A/c XX1234 is debited for Rs.590.00 on 03-12-26 towards Annual Maintenance Charges. Avl bal: Rs 19,410.00',
    { amount: 590, direction: 'debit', last4: '1234', balance: 19410 }],
  ['HDFC cheque', 'VM-HDFCBK', 'Rs 10,000.00 debited from a/c **1234 on 03-12-26 by Cheque No 000123 Avl bal: Rs 5000.00',
    { amount: 10000, direction: 'debit', last4: '1234', balance: 5000 }],
  ['HDFC card (credit) usage', 'VM-HDFCBK', 'Thank you for using your HDFC Bank Credit Card ending 4455 for Rs 899.00 at NETFLIX on 06-12-2026 10:20:11. Authorization code:- 012345',
    { amount: 899, direction: 'debit', last4: '4455', isCreditCard: true, merchant: 'NETFLIX', category: 'Entertainment' }],
  ['HDFC debit card (BLOCK DC)', 'VM-HDFCBK-S', 'Spent Rs.450 On HDFC Bank Card 2468 At SWIGGY On 2026-12-01:13:05:22. Not You? To Block+Reissue Call 18002586161/SMS BLOCK DC 2468 to 7308080808',
    { amount: 450, isDebitCard: true, isCreditCard: false, merchant: 'SWIGGY' }],
  ['HDFC credit card (BLOCK CC)', 'VM-HDFCBK-S', 'Spent Rs.1,299 On HDFC Bank Card 1357 At AMAZON On 2026-12-02:20:11:09. Not You? To Block+Reissue Call 18002586161/SMS BLOCK CC 1357 to 7308080808',
    { amount: 1299, isDebitCard: false, isCreditCard: true, merchant: 'AMAZON', category: 'Shopping' }],
  ['HDFC e-mandate on card', 'VM-HDFCBK', 'Rs.649.00 debited from HDFC Bank Credit Card ending 4455 towards NETFLIX on 03-12-26 under E-Mandate (SI). Not you? Call 18002586161',
    { amount: 649, direction: 'debit', isCreditCard: true, mode: 'Auto-debit', merchant: 'NETFLIX' }],
  ['HDFC NACH loan EMI', 'AX-HDFCBK-S', ' PAYMENT ALERT! \nINR 7200.00 deducted from HDFC Bank A/C No 8642 towards NAVI FINSERV LIMITED UMRN: HDFC7000000000000001',
    { amount: 7200, direction: 'debit', last4: '8642', merchant: 'NAVI FINSERV LIMITED', mode: 'Auto-debit', category: 'EMI' }],
  ['HDFC refund to card', 'VM-HDFCBK', 'Refund of Rs 499.00 from AMAZON has been credited to your HDFC Bank Credit Card ending 4455 on 03-12-26.',
    { amount: 499, direction: 'credit', category: 'Refund', isCreditCard: true }],
  ['HDFC card bill payment', 'AM-HDFCBK', 'Payment of Rs 15,000.00 received towards your HDFC Bank Credit Card ending 1111 on 05-Dec-26. Thank you.',
    { amount: 15000, direction: 'credit', isCreditCard: true, category: 'Credit Card Bill', excluded: true }],
  ['HDFC interest', 'VM-HDFCBK', 'Interest of Rs 1,234.00 credited to your HDFC Bank A/c XX1234 on 31-DEC-26',
    { amount: 1234, direction: 'credit', category: 'Interest' }],

  // ---------------- ICICI
  ['ICICI UPI debit (merchant credited)', 'JD-ICICIT', 'ICICI Bank Acct XX789 debited for Rs 240.00 on 03-Dec-26; SWIGGY credited. UPI:433712345678. Call 18002662 for dispute. SMS BLOCK 789 to 9215676766.',
    { amount: 240, direction: 'debit', last4: '789', bank: 'ICICI Bank', mode: 'UPI', merchant: 'SWIGGY' }],
  ['ICICI credit', 'JD-ICICIT', 'Dear Customer, Acct XX789 is credited with Rs 50,000.00 on 01-Dec-26 from ACME CORP. UPI:123456789. Avl Bal Rs 1,20,345.50',
    { amount: 50000, direction: 'credit', last4: '789', balance: 120345.5, merchant: 'ACME CORP' }],
  ['ICICI card spend with limit', 'VM-ICICIT', 'INR 1,500.00 spent using ICICI Bank Card XX4006 on 03-Dec-26 on AMAZON. Avl Limit: INR 1,48,500.00. If not you, call 1800 2662/SMS BLOCK 4006 to 9215676766',
    { amount: 1500, direction: 'debit', last4: '4006', isCreditCard: true, balance: 148500, category: 'Shopping', merchant: 'AMAZON' }],
  ['ICICI card payment', 'VM-ICICIT', 'Dear Customer, Payment of INR 25,000.00 has been received on your ICICI Bank Credit Card Account 4xxx4006 on 03-Dec-26. Thank you.',
    { amount: 25000, direction: 'credit', category: 'Credit Card Bill', excluded: true }],
  ['ICICI NACH', 'BZ-ICICIB', 'Your ICICI Bank Account XX789 has been debited with INR 12,345.00 on 05-Dec-26 towards NACH-BAJAJ FINANCE LTD. Available Balance INR 30,000.00',
    { amount: 12345, direction: 'debit', category: 'EMI', mode: 'Auto-debit', balance: 30000 }],
  ['ICICI ATM', 'JD-ICICIT', 'ICICI Bank Acct XX789 debited with INR 5,000.00 on 03-Dec-26 at ATM ICICI MG ROAD. Avl Bal INR 25,000.00',
    { amount: 5000, direction: 'debit', mode: 'ATM', category: 'Cash Withdrawal' }],

  // ---------------- Axis
  ['Axis UPI debit (info)', 'AX-AXISBK', 'INR 1,250.00 debited from A/c no. XX4321 on 02-12-26 at 14:22:10 IST. Info- UPI/P2M/433/ZOMATO LTD. Avl Bal- INR 8,450.00',
    { amount: 1250, direction: 'debit', last4: '4321', balance: 8450, category: 'Food & Dining' }],
  ['Axis "Debit INR" format', 'AX-AXISBK', 'Debit INR 120.00 A/c no. XX4321 03-12-26 10:05:33 UPI/P2A/433712345678/RAHUL SHARMA Not you? SMS BLOCKUPI Cust ID to 919959090002 Axis Bank',
    { amount: 120, direction: 'debit', last4: '4321', mode: 'UPI', bank: 'Axis Bank' }],
  ['Axis "Credit INR" format', 'AX-AXISBK', 'Credit INR 500.00 A/c no. XX4321 03-12-26 11:15:02 UPI/P2A/433712345679/RAHUL SHARMA - Axis Bank',
    { amount: 500, direction: 'credit', last4: '4321', mode: 'UPI' }],
  ['Axis card spend', 'AX-AXISBK', 'Spent INR 450 Axis Bank Card no. XX1122 03-12-26 13:05:22 IST SWIGGY Avl Limit: INR 98,550 Not you? SMS BLOCK 1122 to 919959090002',
    { amount: 450, direction: 'debit', last4: '1122', isCreditCard: true, balance: 98550, category: 'Food & Dining' }],
  ['Axis NEFT credit', 'AX-AXISBK', 'INR 10,000.00 credited to A/c no. XX4321 on 03-12-26 at 10:00:00 IST. Info- NEFT/AXISP00123/RAHUL. Avl Bal- INR 18,450.00 - Axis Bank',
    { amount: 10000, direction: 'credit', mode: 'NEFT', balance: 18450 }],
  ['Axis card payment', 'AX-AXISBK', 'Payment of INR 20,000.00 has been received towards your Axis Bank Credit Card XX1122 on 03-12-26. Avl Limit: INR 1,18,550.',
    { amount: 20000, direction: 'credit', category: 'Credit Card Bill', balance: 118550 }],
  ['Axis cashback', 'AX-AXISBK', 'Cashback of Rs 50.00 credited to your Axis Bank A/c XX4321 on 03-12-26.',
    { amount: 50, direction: 'credit', category: 'Refund' }],

  // ---------------- Kotak
  ['Kotak UPI sent', 'VK-KOTAKB', 'Sent Rs.200.00 from Kotak Bank AC X9876 to swiggy@icici on 03-12-26.UPI Ref 433712345678. Not you, kotak.com/fraud',
    { amount: 200, direction: 'debit', last4: '9876', bank: 'Kotak Bank', merchant: 'swiggy@icici', mode: 'UPI' }],
  ['Kotak UPI received', 'VK-KOTAKB', 'Received Rs.500.00 in your Kotak Bank AC X9876 from rahul@okhdfcbank on 03-12-26.UPI Ref:433712345678.',
    { amount: 500, direction: 'credit', merchant: 'rahul@okhdfcbank' }],
  ['Kotak credit card', 'VK-KOTAKB', 'Your Kotak Credit Card XX3344 has been used for INR 1,999.00 at Myntra on 03-Dec-2026. Avl limit INR 50,000',
    { amount: 1999, direction: 'debit', isCreditCard: true, last4: '3344', merchant: 'Myntra', category: 'Shopping', balance: 50000 }],
  ['Kotak debit card', 'VK-KOTAKB', 'Rs.1,500.00 spent at DMART on Kotak Debit Card XX1122 on 03-12-26. Avl bal Rs.12,000.00',
    { amount: 1500, isDebitCard: true, merchant: 'DMART', category: 'Groceries' }],

  // ---------------- Public sector banks
  ['PNB UPI debit', 'BP-PNBSMS', 'A/c XX1234 debited INR 500.00 Dt 03-12-26 13:05:22 thru UPI:433712345678. Bal INR 2,000.00 Not u?Fwd this SMS to 9264092640 to block UPI.-PNB',
    { amount: 500, direction: 'debit', bank: 'PNB', mode: 'UPI', balance: 2000 }],
  ['PNB UPI credit', 'BP-PNBSMS', 'A/c XX1234 credited INR 1,000.00 Dt 03-12-26 13:05:22 thru UPI:433712345678. Bal INR 3,000.00 -PNB',
    { amount: 1000, direction: 'credit', balance: 3000 }],
  ['BoB Dr./Cr. format', 'BP-BOBTXN', 'Rs.300.00 Dr. from A/C XXXXXX1234 and Cr. to swiggy@icici. Ref:433712345678. AvlBal:Rs5000.00(2026:12:03 13:05:22). Not you? Call 18005700-BOB',
    { amount: 300, direction: 'debit', last4: '1234', bank: 'Bank of Baroda', merchant: 'swiggy@icici', balance: 5000 }],
  ['BoB credit', 'BP-BOBTXN', 'Rs.2000 Credited to A/c ...1234 thru UPI/433712345678 by rahul@okaxis. Total Bal:Rs.7000.00CR. Avlbl Amt:Rs.7000.00(03-12-2026 13:05:22) - Bank of Baroda',
    { amount: 2000, direction: 'credit', merchant: 'rahul@okaxis' }],
  ['Canara debit', 'VM-CANBNK', 'An amount of INR 1,500.00 has been DEBITED to your account XXX1234 on 03/12/2026 towards UPI/433712345678/SWIGGY. Total Avail.bal INR 8,500.00. - Canara Bank',
    { amount: 1500, direction: 'debit', bank: 'Canara Bank', balance: 8500, category: 'Food & Dining' }],
  ['Canara credit', 'VM-CANBNK', 'An amount of INR 2,000.00 has been CREDITED to your account XXX1234 on 03/12/2026 towards NEFT-RAHUL. Total Avail.bal INR 10,500.00 - Canara Bank',
    { amount: 2000, direction: 'credit', balance: 10500 }],
  ['Union Bank "Rs:" amounts', 'AD-UNIONB', 'A/c *1234 Debited for Rs:500.00 on 03-12-2026 13:05:22 by Mob Bk ref no 433712345678 Avl Bal Rs:12,000.00.If not you, Call 1800222243 -Union Bank of India',
    { amount: 500, direction: 'debit', last4: '1234', bank: 'Union Bank', balance: 12000 }],
  ['Bank of India', 'AD-BOIIND', 'BOI - Rs 1500.00 debited from your Ac XX1234 on 03-12-26 by UPI ref 433712345678. Avl Bal 5000.00',
    { amount: 1500, direction: 'debit', bank: 'Bank of India', mode: 'UPI' }],
  ['Indian Bank', 'AD-INDBNK', 'Your a/c XX1234 is debited for Rs.750.00 on 03-12-26 by UPI to zomato@hdfcbank. Avl Bal Rs.3,250.00 -Indian Bank',
    { amount: 750, direction: 'debit', bank: 'Indian Bank', merchant: 'zomato@hdfcbank' }],
  ['Central Bank of India', 'AD-CBoI', 'Your A/c XX1234 debited for Rs. 2,000.00 on 03-12-2026 through UPI. Bal Rs.8,000.00 - Central Bank of India',
    { amount: 2000, direction: 'debit', bank: 'Central Bank of India' }],
  ['Indian Overseas Bank', 'AD-IOBCHN', 'Your a/c no XXXXX1234 debited for Rs.400.00 on 03-12-26 UPI Ref 433712345678. Avl Bal Rs 600.00 -IOB',
    { amount: 400, direction: 'debit', bank: 'Indian Overseas Bank' }],
  ['IDBI', 'AD-IDBIBK', 'Your IDBI Bank A/c XX1234 debited for Rs 999.00 towards NETFLIX on 03-12-26. Bal Rs 9,001.00',
    { amount: 999, direction: 'debit', bank: 'IDBI Bank', merchant: 'NETFLIX' }],
  ['UCO Bank', 'AD-UCOBNK', 'A/c XX1234 Debited with Rs.150.00 on 03-12-2026 by UPI-433712345678. Avl Bal Rs.850.00 -UCO Bank',
    { amount: 150, direction: 'debit', bank: 'UCO Bank' }],
  ['Bank of Maharashtra', 'AD-MAHABK', 'Your A/c XX1234 debited by Rs. 300.00 on 03-12-26 by UPI 433712345678. Avl Bal Rs. 700.00 Bank of Maharashtra',
    { amount: 300, direction: 'debit', bank: 'Bank of Maharashtra' }],

  // ---------------- Private / small finance / payments banks
  ['IDFC First UPI', 'AD-IDFCFB', 'Your A/C XXXXXXX1234 has been debited by INR 999.00 on 03/12/2026 13:05 for UPI to NETFLIX. New Bal: INR 21,000.00. Call 18002588181 if not done by you. - IDFC FIRST Bank',
    { amount: 999, direction: 'debit', bank: 'IDFC First', merchant: 'NETFLIX', category: 'Entertainment' }],
  ['IndusInd credit card', 'AD-INDUSB', 'Your IndusInd Bank Credit Card XX5544 has been used for INR 2,000.00 at RELIANCE DIGITAL on 03/12/2026. Avl limit: INR 48,000.00',
    { amount: 2000, direction: 'debit', isCreditCard: true, bank: 'IndusInd Bank', merchant: 'RELIANCE DIGITAL', balance: 48000 }],
  ['Yes Bank', 'AD-YESBNK', 'INR 350.00 debited from YES BANK A/c XX1234 on 03-DEC-2026 towards UPI/433712345678/ZOMATO. Avl Bal INR 4,650.00',
    { amount: 350, direction: 'debit', bank: 'Yes Bank', category: 'Food & Dining' }],
  ['Federal Bank', 'AD-FEDBNK', 'Rs 450.00 debited from your A/c XX1234 to VPA swiggy@icici on 03-12-2026 13:05:22. UPI Ref:433712345678. Bal:Rs 2,550.00 -Federal Bank',
    { amount: 450, direction: 'debit', bank: 'Federal Bank', merchant: 'swiggy@icici', balance: 2550 }],
  ['RBL card (Avl Lmt)', 'AD-RBLCRD', 'Your RBL Bank Credit Card ending 7788 has been used for Rs 1,250.00 at BOOKMYSHOW on 03-12-26. Avl Lmt: Rs 45,000',
    { amount: 1250, direction: 'debit', bank: 'RBL Bank', isCreditCard: true, balance: 45000, category: 'Entertainment' }],
  ['AU Small Finance', 'AD-AUBANK', 'Dear Customer, your AU Bank A/c XX1234 is debited for INR 750.00 on 03-DEC-2026 by UPI-433712345678-UBER. Avl Bal INR 5,250.00',
    { amount: 750, direction: 'debit', bank: 'AU Bank', category: 'Transport' }],
  ['Standard Chartered card', 'AD-SCBANK', 'Your Standard Chartered Credit Card no XX1111 has been used for INR 5,000.00 at MAKEMYTRIP on 03/12/26.',
    { amount: 5000, direction: 'debit', isCreditCard: true, bank: 'Standard Chartered', category: 'Travel' }],
  ['Amex', 'AD-AMEXIN', "Alert: You've spent INR 4,500.00 on your AMEX card ** 11005 at TAJ HOTELS on 3 December 2026 at 08:30 PM IST. Call 18004190691 if this was not made by you.",
    { amount: 4500, direction: 'debit', bank: 'American Express', isCreditCard: true, last4: '1005', category: 'Travel' }],
  ['HSBC card', 'AD-HSBCIN', 'Your HSBC Credit Card ending with 2233 has been used for INR 899.00 at SPOTIFY on 03 Dec 26.',
    { amount: 899, direction: 'debit', bank: 'HSBC', isCreditCard: true, last4: '2233', category: 'Entertainment' }],
  ['Citi card', 'AD-CITIBK', 'Rs.1,200.00 was spent on your Citibank credit card ending 4321 on 03-DEC-26 at UBER INDIA.',
    { amount: 1200, direction: 'debit', bank: 'Citi', isCreditCard: true, category: 'Transport' }],
  ['OneCard', 'AD-ONECRD', 'You have spent ₹ 650 at SWIGGY on your OneCard ending 0123. Available limit: ₹ 49,350',
    { amount: 650, direction: 'debit', bank: 'OneCard', isCreditCard: true, balance: 49350 }],
  ['DBS', 'AD-DBSBNK', 'Your DBS Bank a/c XX1234 is debited with INR 220.00 on 03-12-26 for UPI txn to chaiwala@okaxis. Avl Bal INR 780.00',
    { amount: 220, direction: 'debit', bank: 'DBS Bank', merchant: 'chaiwala@okaxis' }],
  ['Bandhan', 'AD-BANDHN', 'INR 500.00 debited from your Bandhan Bank A/c XX1234 on 03-12-2026 UPI Ref 433712345678. Avl Bal INR 1,500.00',
    { amount: 500, direction: 'debit', bank: 'Bandhan Bank' }],
  ['South Indian Bank', 'AD-SIBSMS', 'Your A/c XX1234 debited Rs.100.00 on 03-12-26 for UPI. Bal Rs 900.00 - South Indian Bank',
    { amount: 100, direction: 'debit', bank: 'South Indian Bank' }],
  ['Karnataka Bank', 'AD-KBLBNK', 'Your A/c XX1234 is credited with Rs 3,000.00 on 03-12-2026 by NEFT from RAHUL. Bal Rs 13,000.00 - Karnataka Bank',
    { amount: 3000, direction: 'credit', bank: 'Karnataka Bank', mode: 'NEFT' }],
  ['Paytm Payments Bank', 'AD-PAYTMB', 'Rs.100 sent to swiggy@paytm from PPBL a/c 91XX1234. UPI Ref:433712345678. Balance: Rs.900',
    { amount: 100, direction: 'debit', bank: 'Paytm Payments Bank', merchant: 'swiggy@paytm', balance: 900 }],
  ['Airtel Payments Bank', 'AD-AIRBNK', 'Rs 200 debited from your Airtel Payments Bank a/c for UPI txn to zomato@hdfcbank. Ref 433712345678',
    { amount: 200, direction: 'debit', bank: 'Airtel Payments Bank', merchant: 'zomato@hdfcbank' }],
  ['India Post Payments Bank', 'AD-IPBMSG', 'Rs. 500.00 debited from IPPB A/c XX1234 on 03-12-2026 via UPI to grocer@ybl. Bal Rs. 1,500.00',
    { amount: 500, direction: 'debit', bank: 'India Post Payments Bank', merchant: 'grocer@ybl' }],

  // ---------------- other money movements
  ['FASTag toll', 'AD-HDFCFT', 'Your FASTag Tag ID 34161FA82033 has been debited by Rs.65.00 at NH48 TOLL PLAZA on 03-12-2026. Avl Bal Rs.435.00',
    { amount: 65, direction: 'debit', category: 'Transport', balance: 435 }],
  ['EMI debit from bank', 'VM-HDFCBK', 'EMI of Rs 7,200 for your loan a/c XX0123 has been debited from your A/c XX1234 on 05-12-26',
    { amount: 7200, direction: 'debit', category: 'EMI' }],
  ['SIP debit', 'VM-HDFCBK', 'Your SIP of Rs 5,000.00 in AXIS BLUECHIP FUND has been debited from A/c XX1234 on 05-12-26',
    { amount: 5000, direction: 'debit', category: 'Investment', bank: 'HDFC Bank' }],
  ['Insurance premium NACH', 'VM-ICICIB', 'Rs 1,500.00 debited from A/c XX789 on 03-12-26 for LIC PREMIUM via NACH.',
    { amount: 1500, direction: 'debit', category: 'Insurance', mode: 'Auto-debit' }],
  ['UPI reversal', 'AD-SBIUPI', 'Rs.250.00 credited to your A/c XX1234 on 03-12-26 as reversal of UPI txn 433712345678 -SBI',
    { amount: 250, direction: 'credit', category: 'Refund' }],
  ['RTGS credit', 'VM-HDFCBK', 'INR 2,50,000.00 credited to HDFC Bank A/c XX1234 on 03-12-26 via RTGS from ACME CORP. Avl bal INR 3,00,000.00',
    { amount: 250000, direction: 'credit', balance: 300000 }],
  ['SMS charges debit', 'VM-HDFCBK', 'Dear customer, Rs 17.70 has been debited from A/c XX1234 towards SMS charges for the quarter.',
    { amount: 17.7, direction: 'debit' }],
  ['Rupee symbol amounts', 'VK-KOTAKB', '₹1,250.50 debited from Kotak Bank A/c X9876 to blinkit@hdfcbank on 03-12-26',
    { amount: 1250.5, direction: 'debit', merchant: 'blinkit@hdfcbank', category: 'Groceries' }],
  ['Amount with /-', 'VM-NAVIFN', 'Rs.7,200/- debited from your A/c XX1234 on 05-12-26 towards NAVI FINSERV EMI.',
    { amount: 7200, direction: 'debit', category: 'EMI' }],

  // ---------------- must be ignored
  ['OTP', 'VM-HDFCBK', '123456 is the OTP for txn of INR 2000.00 at AMAZON on HDFC Bank card ending 1234. Valid till 10:20. Do not share OTP.', null],
  ['one time password', 'AX-AXISBK', 'Use 482910 as your one time password for purchase of Rs 999 at FLIPKART on Axis Bank card XX1122.', null],
  ['statement generated', 'AD-SBICRD', 'Your SBI Card statement is generated. Total amount due Rs 12,000, minimum amount due Rs 600, due date 20-Dec-26.', null],
  ['bill due reminder', 'VM-HDFCBK', 'Your HDFC Bank Credit Card bill of Rs 12,000 is due on 20-Dec-26. Pay now to avoid late fees.', null],
  ['EMI due reminder', 'VM-BAJAJF', 'Your EMI of Rs 7,200 is due on 05-Dec-26. Please keep sufficient balance in your account.', null],
  ['will be debited (autopay notice)', 'VM-HDFCBK', 'Rs 1,500 will be debited from your account on 05-12-26 towards NETFLIX autopay.', null],
  ['collect request', 'VK-PAYTMB', 'Rahul has requested money Rs 500 from you on Paytm. Click to pay.', null],
  ['collect request (VPA)', 'AD-SBIUPI', 'swiggy@icici has requested Rs 500 from your UPI ID. Approve in your UPI app.', null],
  ['pre-approved loan', 'JD-ICICIB', 'Congratulations! You are eligible for a pre-approved personal loan of Rs 5,00,000. Apply now.', null],
  ['cashback promo', 'AD-PAYTMB', 'Get Rs 100 cashback on your first UPI payment of Rs 500 or more! T&C apply.', null],
  ['declined', 'AX-AXISBK', 'Transaction of Rs 4,000 at FLIPKART on your Axis card ending 9999 has been declined due to insufficient limit.', null],
  ['failed UPI', 'AD-SBIUPI', 'Your UPI payment of Rs 500 to swiggy@icici has failed. Amount if debited will be refunded in 3 days.', null],
  ['pending UPI', 'VM-HDFCBK', 'Your UPI txn of Rs 250 to SWIGGY is pending. Please do not retry. Ref 433712345678', null],
  ['mandate created', 'VM-HDFCBK', 'E-mandate created successfully for Rs 649 towards NETFLIX on your HDFC Bank Credit Card ending 4455.', null],
  ['balance enquiry', 'AD-SBIINB', 'Your a/c XX1234 balance is Rs 5,000.00 as on 03-12-26.', null],
  ['limit increase', 'AD-SBICRD', 'Good news! Your SBI Card credit limit has been increased to Rs 2,00,000.', null],
  ['reward points', 'VM-HDFCBK', 'You have earned 120 reward points on your purchase of Rs 1,200 at AMAZON using HDFC Bank Credit Card.', null],
  ['pay your bill', 'AD-BESCOM', 'Pay your electricity bill of Rs 1,200 before 10-Dec to avoid late fee.', null],
  ['card blocked', 'VM-HDFCBK', 'Your HDFC Bank Debit Card ending 2468 has been blocked as requested.', null],
  ['lender receipt (bank debit is the record)', 'VM-NAVIFN', 'Payment Successful: Advance EMI of Rs.7,200/- received towards Navi Finserv loan account 010016732131 for November 2026.', null],
  ['personal SMS', '+919876543210', 'Bro I paid Rs 500 for dinner, send me back', null],
  // ---------------- Real formats from a phone inbox (account numbers, names and refs changed)
  ['HDFC UPI sent (real)', 'VM-HDFCBK-S', 'Sent Rs.1000.00 From HDFC Bank A/C *1111 To RAVI KUMAR SHAH On 03/12/26 Ref 633713000001 Not You? Call 18002586161/SMS BLOCK UPI to 7308080808',
    { amount: 1000, direction: 'debit', last4: '1111', bank: 'HDFC Bank', merchant: 'RAVI KUMAR SHAH', mode: 'UPI' }],
  ['HDFC UPI sent to M/S. shop (real)', 'VM-HDFCBK-T', 'Sent Rs.1500.00 From HDFC Bank A/C *1111 To M/S.ACME HEALTHCARE LLP On 24/08/26 Ref 623650000002 Not You? Call 18002586161/SMS BLOCK UPI to 7308080808',
    { amount: 1500, direction: 'debit', merchant: 'ACME HEALTHCARE LLP' }],
  ['HDFC UPI mandate (real)', 'VM-HDFCBK-S', 'UPI Mandate: Sent Rs.1499.00 from HDFC Bank A/c 1111 To Amazon India 10/03/26 Ref 606985000003 Not You? Call 18002586161/SMS BLOCK UPI to 7308080808',
    { amount: 1499, direction: 'debit', last4: '1111', merchant: 'Amazon India', mode: 'UPI' }],
  ['HDFC UPI to account, no name (real)', 'JD-HDFCBK-S', 'HDFC Bank:Rs. 18000.00 debited from a/c *1111 on 10/11/26 to a/c **2222 (UPI Ref No. 631440000004). Not you? Call on 18002586161 to report',
    { amount: 18000, direction: 'debit', last4: '1111', merchant: null }],
  ['HDFC credit alert from VPA (real)', 'VM-HDFCBK-S', 'Credit Alert! Rs.7000.00 credited to HDFC Bank A/c XX1111 on 04-12-26 from VPA *9090@okaxis (UPI 670457000005)',
    { amount: 7000, direction: 'credit', last4: '1111', merchant: '*9090@okaxis', mode: 'UPI' }],
  ['HDFC IMPS received (real)', 'JM-HDFCBK-S', 'Received! INR 4.00 in HDFC Bank A/c xx1111 On 04-11-26 For IMPS -NAVI FINSERV LIMITED- 630808000006 Avl bal INR 11,397.38',
    { amount: 4, direction: 'credit', last4: '1111', merchant: 'NAVI FINSERV LIMITED', mode: 'IMPS', balance: 11397.38 }],
  ['HDFC NEFT salary (real)', 'VM-HDFCBK-S', 'Update! INR 72,767.00 deposited in HDFC Bank A/c XX1111 on 07-MAR-26 for NEFT Cr-BKID0008402-ACME WIDGETS PRIVATE LIMITED-RAVI KUMAR-BKIDY26066500007.Avl bal INR 1,16,671.56. Cheque deposits in A/C are subject to clearing',
    { amount: 72767, direction: 'credit', merchant: 'ACME WIDGETS PRIVATE LIMITED', mode: 'NEFT', balance: 116671.56 }],
  ['HDFC EMI debit (real)', 'VM-HDFCBK-S', 'UPDATE: INR 5,365.00 debited from HDFC Bank XX1111 on 05-DEC-25. Info: EMI 466190008 Chq S4661900080061 1225466190008. Avl bal:INR 13,482.39',
    { amount: 5365, direction: 'debit', last4: '1111', category: 'EMI' }],
  ['HDFC debit card at padded name (real)', 'AD-HDFCBK-S', 'Spent Rs.310.85 From HDFC Bank Card x3333 At _MC DONALDS. On 2026-11-17:18:39:42 Bal Rs.28114.51 Not You? Call 18002586161/SMS BLOCK DC 3333 to 7308080808',
    { amount: 310.85, direction: 'debit', last4: '3333', isDebitCard: true, isCreditCard: false, merchant: 'MC DONALDS', mode: 'Card' }],
  ['HDFC debit card dots + underscore (real)', 'AD-HDFCBK-S', 'Spent Rs.515 From HDFC Bank Card x3333 At ..CITY CARE HOSPITAL_ On 2026-10-02:13:54:09 Bal Rs.5368.81 Not You? Call 18002586161/SMS BLOCK DC 3333 to 7308080808',
    { amount: 515, merchant: 'CITY CARE HOSPITAL', category: 'Health' }],
  ['HDFC ATM withdrawal (real)', 'AD-HDFCBK-S', 'Withdrawn Rs.1000 From HDFC Bank Card x3333 At MG ROAD PUNE On 2026-11-28:17:25:31 Bal Rs.19155.31 Not You? Call 18002586161/SMS BLOCK DC 3333 to 7308080808',
    { amount: 1000, direction: 'debit', isDebitCard: true, mode: 'ATM', balance: 19155.31 }],
  ['HDFC credit card spent (real)', 'AD-HDFCBK-S', 'Spent Rs.3423.25 On HDFC Bank Card 4444 At _AVENUE SUPERMARTS. On 2026-09-06:14:07:36.Not You? To Block+Reissue Call 18002586161/SMS BLOCK CC 4444 to 7308080808',
    { amount: 3423.25, direction: 'debit', last4: '4444', isCreditCard: true, merchant: 'AVENUE SUPERMARTS' }],
  ['HDFC credit card UPI (real)', 'AD-HDFCBK-S', 'Txn Rs.120.00 On HDFC Bank Card 5555 At paytm.s26x29p@pty by UPI 128686000008 On 29-08 Not You? Call 18002586161/SMS BLOCK CC 5555 to 7308080808',
    { amount: 120, direction: 'debit', last4: '5555', isCreditCard: true, merchant: 'paytm.s26x29p@pty', mode: 'UPI' }],
  ['HDFC credit card AutoPay success (real)', 'AD-HDFCBK-S', 'AutoPay (E-mandate) Success! For NETFLIX Txn Amt:INR649.00 Dt:15/11/2026 Via:HDFC Bank CC 4444 Mandate ID: AbCdEfGh For queries/block+reissue, Call 18002586161/SMS BLOCK CC 4444 to 7308080808',
    { amount: 649, direction: 'debit', last4: '4444', isCreditCard: true, merchant: 'NETFLIX', category: 'Entertainment' }],
  ['HDFC card bill paid, "Online Payment ... credited to your card" (real)', 'JM-HDFCBK-S', 'HDFC Bank Cardmember, Online Payment of Rs.6853 vide Ref# 249PMN7QAPJ9QQM was credited to your card ending 4444 On 06/SEP/2026_value Date 06/SEP/2026',
    { amount: 6853, direction: 'credit', last4: '4444', isCreditCard: true, category: 'Credit Card Bill', excluded: true }],
  ['HDFC card bill paid, short form (real)', 'JM-HDFCBK-S', 'HDFC Bank Cardmember, Payment of Rs 11000 was credited to your card ending 4444 on 04/NOV/2026.',
    { amount: 11000, direction: 'credit', isCreditCard: true, category: 'Credit Card Bill', excluded: true }],
  ['HDFC card bill paid, capitals (real)', 'VM-HDFCBK-S', 'DEAR HDFCBANK CARDMEMBER, PAYMENT OF Rs. 1000.00 RECEIVED TOWARDS YOUR CREDIT CARD ENDING WITH 4444 ON 15-11-2026.YOUR AVAILABLE LIMIT IS RS. 1221.58',
    { amount: 1000, direction: 'credit', isCreditCard: true, category: 'Credit Card Bill', excluded: true }],
  ['HDFC refund to credit card (real)', 'VM-HDFCBK-S', 'Alert! Rs. 2 refunded by AMAZON WEB SERVICES MUMBAI IN on 14/JUL/2025 & adjusted against HDFC Bank Credit Card 4444 View updated balance here: https://hdfcbk.io/HDFCBK/s/abc',
    { amount: 2, direction: 'credit', isCreditCard: true, category: 'Refund' }],
  ['BOB UPI debit to VPA (real)', 'JX-BOBSMS-S', 'Rs.80.00 Dr. from A/C XXXXXX6666 and Cr. to q731270001@ybl. Ref:670243000009. AvlBal:Rs408.31(2026:12:02 03:15:05). Not you? Call 18005700/5000-BOB',
    { amount: 80, direction: 'debit', last4: '6666', bank: 'Bank of Baroda', merchant: 'q731270001@ybl', mode: 'UPI', balance: 408.31 }],
  ['BOB older UPI debit (real)', 'JX-BOBSMS-S', 'Rs.169.25 debited from A/C XXXXXX6666 and trf to zomato.payu@axisbank. Ref:517741000010. Avl Bal:Rs 3146.38. Not you? Call 18005700/5000-BOB',
    { amount: 169.25, direction: 'debit', merchant: 'zomato.payu@axisbank', category: 'Food & Dining', mode: 'UPI' }],
  ['BOB UPI credit, no account number (real)', 'JX-BOBSMS-S', 'Dear BOB UPI User: Your account is credited with INR 6800.00 on 2026-12-03 06:19:33 PM by UPI Ref No 670312000011; AvlBal: Rs7088.31 - BOB',
    { amount: 6800, direction: 'credit', bank: 'Bank of Baroda', last4: null, mode: 'UPI', balance: 7088.31 }],
  ['BOB IMPS credit (real)', 'JX-BOBSMS-S', 'Rs.1 credited to A/C xx6666 on 07-01-26 06:55:38 from A/C xx7777. IMPS Ref 600706000012. Avlbl:1394.95.-BOB',
    { amount: 1, direction: 'credit', last4: '6666', mode: 'IMPS' }],
  ['HDFC loan closure reminder (real)', 'AX-HDFCBK-S', 'Loan Closure Pending: HDFC Bank Loan closure is on hold due to unpaid charges of Rs. 450. Pay at https://1.hdfc.bank.in/HDFCBK/s/abc . Ignore if paid.', null],
  ['slice repay reminder (real)', 'AD-SLCEIT-S', 'Repaying your slice dues on time can increase your purchase power and improve the credit score. Click here to pay Rs. 1,303.58 today: bit.ly/slice-repay. For more info, refer to mail from slice. - slice', null],
  ['IDFC EMI bounced (real)', 'BP-IDFCFB-S', 'Dear Customer, EMI of INR 3683 towards TWO WHEELER LOANS a/c no XXXXX1111 has bounced & EMI debit will be re-attempted on 06-Aug-2025. Please maintain sufficient balance in your bank a/c to avoid CIBIL impact & further charges.', null],
  ['Kotak FASTag toll (prepaid tag, top-up was the spend) (real)', 'CP-KOTAKB-S', 'Kotak FASTag:Rs.125.00 Toll paid at Plaza Tol for GJ00XX0000 on 01-05-2026@20:07 .Bal.375.00.Visit https://fastag.kotak.bank.in for disputes.', null],
  ['HDFC card txn declined (real)', 'AD-HDFCBK-S', 'Txn Declined: Rs.649.00 on HDFC Bank Credit Card 4444 at NETFLIX due to low funds. Pay dues/raise limit: hdfcbk.io/HDFCBK/K/abc', null],
  ['HDFC card statement (real)', 'VD-HDFCBK-S', 'HDFC Bank Credit Card XX4444 Statement: Total due: Rs.2,366.00 Min.due: Rs.2,366.00 Pay by 06-06-2026 View: https://1.hdfc.bank.in/HDFCBK/s/a/abc', null],
  ['HDFC e-mandate pre-debit notice (real)', 'VM-HDFCBK-S', 'E-Mandate! Rs.299.00 will be deducted on 26/01/26, 00:00:00 For Disney Hotstar mandate UMN abc@ybl Maintain Balance -HDFC Bank', null],
  ['Google Pay collect request via ICICI (real)', 'VM-ICICIT-S', 'Zepto has requested money through Google-pay. On approval, Rs 224.00 will be debited from your Bank Account-ICICI Bank.', null],
  ['HDFC OTP for card txn (real)', 'JM-HDFCBK-S', 'OTP is 144164 for txn of INR 149.00 at GOOGLE on HDFC Bank card ending 3333. Valid till 03:28. Do not share OTP for security reasons', null],
  // ---------------- IDFC FIRST loan (real wording, numbers masked): the loan number is not an account of ours
  ['IDFC loan payment receipt', 'AX-IDFCFB-S', 'Dear Customer, thank you for the payment of INR 3683 towards your Loan Account *****1111 on 01-DEC-26. Team IDFC FIRST Bank', null],
  ['IDFC EMI due alert', 'AX-IDFCFB-S', 'EMI Alert ! \nRs 3683 EMI for your TWO WHEELER LOAN a/c XXXXX1111 is due on 02/12/2026 & will be debited from a/c XXXXXXXXXX2222. Keep your account funded before 02/12/2026 to avoid charges & Re-presentation. For details click https://idfcfs.bank.in/IDFCFB/abc  IDFC FIRST Bank', null],
  ['IDFC EMI not debited (excess paid)', 'AX-IDFCFB-S', 'Dear Customer, Your EMI due on 2026-11-02 will not be debited as there is an excess amount in your TWO WHEELER LOAN loan a/c XXXXX1111 if there are no pending / overdue charges in your loan a/c till EMI due date. Click https://idfcfr.in/IDFCFB/abc to view Statement.', null],
  ['IDFC EMI reminder (Gujarati)', 'JX-IDFCFB-S', 'પાછલી વાર જેવી જ રીતે તમારી Two-Wheeler લોનની ₹3,683.00 ની EMI સમય પર ભરો. ખાતામાં ઓછામાં ઓછું ₹3,683.00 બેલેન્સ રાખો. https://idfcfs.bank.in/IDFCFB/abc IDFC FIRST Bank. TCA', null],
  ['IDFC penal charges notice', 'JK-IDFCFB-S', 'Your IDFC FIRST Bank Loan Account penal charges will be revised with effect from 1st July 2026. To know more about the revised charges, please click here: https://idfcfr.in/IDFCFB/abc.', null],
];

/** Bank emails: [label, from, subject + body (plain or HTML), expected]. */
const EMAILS = [
  ['HDFC UPI email', 'HDFC Bank InstaAlerts <alerts@hdfcbank.net>', 'You have done a UPI txn. Check details!. Dear Customer, Rs.250.00 has been debited from account 1234 to VPA swiggy@icici SWIGGY on 03-12-26. Your UPI transaction reference number is 433712345678. If you did not authorize this transaction, please report it immediately.',
    { amount: 250, direction: 'debit', bank: 'HDFC Bank', last4: '1234', merchant: 'swiggy@icici', mode: 'UPI' }],
  ['HDFC credit card email', 'alerts@hdfcbank.net', 'Alert : Update on your HDFC Bank Credit Card. Dear Card Member, Thank you for using your HDFC Bank Credit Card ending 4455 for Rs 2,150.00 at ZOMATO on 03-12-2026 21:10:05. Authorization code:- 123456',
    { amount: 2150, direction: 'debit', isCreditCard: true, last4: '4455', merchant: 'ZOMATO' }],
  ['ICICI card email (Info:)', 'credit_cards@icicibank.com', 'Transaction alert for your ICICI Bank Credit Card. Dear Customer, Your ICICI Bank Credit Card XX4006 has been used for a transaction of INR 3,499.00 on Dec 03, 2026 at 08:15:22. Info: MYNTRA. The Available Credit Limit on your card is INR 1,45,001.00',
    { amount: 3499, direction: 'debit', bank: 'ICICI Bank', isCreditCard: true, merchant: 'MYNTRA', balance: 145001 }],
  ['Axis card email', 'alerts@axisbank.com', 'Transaction alert on Axis Bank Credit Card no. XX1122. Dear Customer, Thank you for using your Card no. XX1122 for INR 1,850.00 at FLIPKART on 03-12-2026 13:05:22 IST. Available Limit: INR 96,700.00.',
    { amount: 1850, direction: 'debit', bank: 'Axis Bank', last4: '1122', merchant: 'FLIPKART', balance: 96700 }],
  ['Kotak IMPS email', 'BankAlerts@kotak.com', 'Kotak Bank a/c debited. Dear Customer, Your account xx9876 has been debited with Rs. 2,000.00 on 03-12-2026 towards IMPS to RAHUL SHARMA. Ref: 433712345678.',
    { amount: 2000, direction: 'debit', bank: 'Kotak Bank', mode: 'IMPS' }],
  ['SBI ATM email', 'donotreply.sbiatm@alerts.sbi.co.in', 'Transaction Alert. Dear Customer, Your A/C XXXXX1234 has been debited by Rs 3,000.00 on 03/12/2026 at ATM 123456.',
    { amount: 3000, direction: 'debit', bank: 'SBI', mode: 'ATM' }],
  ['ICICI salary email', 'customercare@icicibank.com', 'Credit alert. Dear Customer, Your ICICI Bank Account XX789 has been credited with INR 85,000.00 on 01-Dec-26. Info: NEFT-ACME CORP SALARY. The Available Balance is INR 1,05,000.00.',
    { amount: 85000, direction: 'credit', category: 'Salary', balance: 105000 }],
  ['HTML table email (HDFC)', 'alerts@hdfcbank.net',
    'View: Account update for your HDFC Bank A/c. ' + htmlToText(`<html><head><style>td{font:12px Arial}</style></head><body><table><tr><td>Dear Customer,</td></tr><tr><td>Rs.&nbsp;1,499.00 has been debited from your HDFC Bank Debit Card ending <b>9012</b> at <b>CROMA</b> on 03-12-2026.</td></tr><tr><td>Available balance: &#8377;18,501.00</td></tr></table><p>***This is an auto generated mail. Please do not reply.***</p></body></html>`),
    { amount: 1499, direction: 'debit', isDebitCard: true, last4: '9012', merchant: 'CROMA', balance: 18501, category: 'Shopping' }],
  ['HTML email with ₹ entity', 'alerts@axisbank.com', htmlToText('<div>Amount Debited: &#x20B9; 2,000.00</div><div>Account Number: XX4321</div><div>Transaction Info: UPI/P2M/433712345678/BLINKIT</div><div>Debited from your Axis Bank account</div>'),
    { amount: 2000, direction: 'debit', last4: '4321', category: 'Groceries' }],
  ['statement email', 'Emailstatements.cards@hdfcbank.net', 'Your HDFC Bank Credit Card Statement for November 2026. Total Amount Due: Rs 15,000.00. Minimum Amount Due: Rs 750.00. Payment Due Date: 20-Dec-2026', null],
  ['promo email', 'offers@axisbank.com', 'Exclusive offer: Get flat Rs 500 cashback on spends of Rs 5,000 with your Axis Bank Credit Card. T&C apply.', null],
  ['order placed (not a payment alert)', 'auto-confirm@amazon.in', 'Your Amazon.in order #403-1234567 of 2 items has been placed. Order total: ₹1,299.00. Arriving Friday.', null],
];

/** Payment-app notifications ("title. text") and receipt emails: read for the app, never stored as transactions. */
const APPS = [
  ['GPay paid', 'Paid ₹250 to Swiggy. ', { amount: 250, direction: 'debit', merchant: 'Swiggy' }],
  ['GPay received ("paid you")', 'Rahul Sharma paid you ₹500. ', { amount: 500, direction: 'credit' }],
  ['PhonePe sent', 'Payment Successful. ₹500 sent to Rahul Sharma', { amount: 500, direction: 'debit', merchant: 'Rahul Sharma' }],
  ['PhonePe received', 'Money received. Received ₹1,000 from Rahul Sharma', { amount: 1000, direction: 'credit', merchant: 'Rahul Sharma' }],
  ['Paytm paid', 'Paid Rs.100 to Chaiwala. Paid via Paytm UPI', { amount: 100, direction: 'debit', merchant: 'Chaiwala' }],
  ['CRED bill payment', 'payment successful. ₹12,000 paid towards your HDFC credit card bill', { amount: 12000, direction: 'debit', category: 'Credit Card Bill' }],
  ['PhonePe receipt email', 'Payment successful. You paid ₹ 349 to Zomato using PhonePe UPI on 03 Dec 2026. Transaction ID T2612031305', { amount: 349, direction: 'debit', merchant: 'Zomato' }],
  ['app reminder (ignore)', 'Electricity bill due. Your BESCOM bill of ₹1,200 is due on 10 Dec. Pay now', null],
  ['app request (ignore)', 'Payment request. Rahul has requested ₹500', null],
];

let pass = 0;
let total = 0;
const failures = [];

function run(group, list, getSender) {
  for (const [label, sender, text, exp] of list) {
    total++;
    const s = getSender(sender);
    const isBankSender = /[A-Za-z]/.test(s);
    const got = isBankSender ? parseMessage(text, s) : null;
    let ok;
    let diff = [];
    if (exp === null) ok = got === null;
    else if (!got) ok = false;
    else {
      diff = Object.entries(exp).filter(([k, v]) => got[k] !== v).map(([k, v]) => `${k}: want ${JSON.stringify(v)} got ${JSON.stringify(got[k])}`);
      ok = diff.length === 0;
    }
    if (ok) pass++;
    else failures.push(`${group} › ${label}\n    ${exp === null ? `should be ignored, got ${JSON.stringify(got && { amount: got.amount, direction: got.direction })}` : got ? diff.join('\n    ') : 'not parsed'}`);
  }
}

run('SMS', SMS, (s) => s);
run('Email', EMAILS, (s) => s);
run('App', APPS.map(([l, t, e]) => [l, '', t, e]), () => 'app');

function check(label, ok, info) {
  total++;
  if (ok) pass++;
  else failures.push(`Other › ${label} ${info ? JSON.stringify(info) : ''}`);
}

const receipt = parseLenderReceipt('Payment Successful: Advance EMI of Rs.7,200/- received towards Navi Finserv loan account 010016732131 for November 2026.');
check('lender receipt amount', receipt?.amount === 7200 && receipt.direction === 'debit', receipt);
check('card payment is not a lender receipt', parseLenderReceipt('Payment of Rs 15,000.00 received towards your HDFC Bank Credit Card ending 1111 on 05-Dec-26.') === null);
check('bank NACH debit is not a lender receipt', parseLenderReceipt('INR 7200.00 deducted from HDFC Bank A/C No 8642 towards NAVI FINSERV LIMITED') === null);
const idfc = parseLenderReceipt('Dear Customer, thank you for the payment of INR 3683 towards your Loan Account *****1111 on 01-DEC-26. Team IDFC FIRST Bank');
check('IDFC "thank you for the payment ... loan" is a lender receipt', idfc?.amount === 3683 && idfc.direction === 'debit', idfc);
// Only banks' SMS are read: shops, wallets and apps announce money the bank alert already reports.
const notBank = [
  ['JX-IRSMSa-S', 'Rs.20.00 debited from your RWallet Account on Nov 27 2026 11:47PM . Available Balance Rs.58.30. Indian Railway'],
  ['VA-QCAMZN-T', 'Payment of Rs 168.00 using Apay balance is successful at A.in. Updated balance is Rs 95.73. - SMS via Pine Labs'],
  ['CP-ZOMATO-S', 'Refund of Rs. 223.09 for your Zomato order from Some Restaurant has been initiated and will be credited by Sep 11, 2026. -ZOMATO'],
  ['AD-AIRBIL-S', 'Hi Ravi, we have received a payment of Rs. 136.00 for your Airtel Wi-Fi ID 0000_wifi. To download the payment receipt, click https://x'],
  ['JD-NAVIHQ-S', 'Interest refund of Rs. 4.00 has been processed for your Navi Finserv loan account 0100000000 for early payment of Nov 2026 EMI.'],
  ['AX-DBSBPL-S', 'NSE Rs 3850 received in Account 9999999999 Full balance is ready for use. Claim now within 24h! bit.ly/xyz'],
  ['CP-ESPRSO-S', 'Your account just received Rs 3,000 as a special VIP gift! Withdraw instantly before it s gone. Tap: cutt.ly/xyz'],
  ['+919876543210', 'Sent Rs.500.00 From HDFC Bank A/C *1111 To SWIGGY On 03/12/26'],
];
for (const [s, t] of notBank) check(`not a bank SMS: ${s}`, !isBankSms(s, t));
check('bank sender ID is a bank SMS', isBankSms('JX-BOBSMS-S', 'Rs.80.00 Dr. from A/C XXXXXX6666'));
check('unknown sender naming a bank is a bank SMS', isBankSms('AD-XYZBNK-S', 'Rs 500 debited from your HDFC Bank A/c XX1111'));
const own = parseMessage('Rs.7000.00 Dr. from A/C XXXXXX6666 and Cr. to myname9090-1@okicici. Ref:670457000013. AvlBal:Rs48.31(2026:12:04 06:44:11). Not you? Call 18005700/5000-BOB', 'JK-BOBSMS-S', { myVpas: ['MyName9090-1@okicici'] });
check('payment to my own UPI ID is a transfer, not spending', own?.category === 'Transfer' && own.excluded === true, own);
const ownIn = parseMessage('Credit Alert! Rs.500.00 credited to HDFC Bank A/c XX1111 on 04-08-26 from VPA myname9090@okaxis (UPI 658204000014)', 'AD-HDFCBK-S', { myVpas: ['myname9090@okaxis'] });
check('money from my own UPI ID is a transfer, not income', ownIn?.category === 'Transfer' && ownIn.excluded === true, ownIn);
// The user's own name, as banks write it: reordered, shortened, with "Mr".
const me = ['Ravi Kumar Shah'];
for (const n of ['RAVI KUMAR SHAH', 'SHAH RAVI KUMAR', 'Mr RAVI SHAH', 'RAVI KUMAR SH', 'ravi shah'])
  check(`own name: ${n}`, isOwnParty(n, [], me));
for (const n of ['KUMAR SHAH', 'RAVI', 'RAVI MEHTA', 'PRIYA RAVI SHAH', 'RAVINDRA KUMAR SHAH STORES', 'ravi@okaxis', null])
  check(`not own name: ${n}`, !isOwnParty(n, [], me));
const toSelf = parseMessage('Sent Rs.4000.00 From HDFC Bank A/C x1111 To RAVI KUMAR SHAH On 03/07/25 Ref 107471000015 Not You? Call 18002586161/SMS BLOCK UPI to 7308080808', 'VM-HDFCBK-S', { myNames: me });
check('UPI sent to my own name is a transfer', toSelf?.category === 'Transfer' && toSelf.excluded === true, toSelf);
const fromSelf = parseMessage('Received! INR 5,000.00 in HDFC Bank A/c xx1111 On 02-06-26 For IMPS -SHAH RAVI KUMAR- FTIMPS000016 Avl bal INR 15,962.20', 'VD-HDFCBK-S', { myNames: me });
check('IMPS from my own name is a transfer', fromSelf?.category === 'Transfer', fromSelf);
const toOther = parseMessage('Sent Rs.400.00 From HDFC Bank A/C x1111 To PRIYA SHAH On 03/07/25 Ref 107471000017', 'VM-HDFCBK-S', { myNames: me });
check('UPI to someone else is still spending', toOther?.category !== 'Transfer', toOther);
const loanDebit = parseMessage('Rs 3683 debited from your a/c XX2222 towards loan EMI on 02-12-26. -Some Bank', 'VM-SOMEBK');
check('bank debit "towards loan" is still a debit', loanDebit?.direction === 'debit' && loanDebit.amount === 3683, loanDebit);
check('"BLOCK DC" means debit card', mentionsDebitCard('SMS BLOCK DC 2468 to 7308080808'));
check('"BLOCK CC" is not a debit card', !mentionsDebitCard('SMS BLOCK CC 1357 to 7308080808'));
const listed = parseMessage('Rs 75 debited for UPI txn to shop@okaxis. Payer myname@axisb. Ref 11', 'AX-AXISBK', { myVpas: ['MyName@axisb'] });
check('own UPI ID names the app', listed?.app === 'CRED', listed);
check("shop's UPI handle doesn't name the app", parseMessage('Sent Rs.500.00 From HDFC Bank A/C x1234 To swiggy@ybl On 01/12/26 Ref 433512345678', 'VM-HDFCBK-S')?.app === null);

for (const f of failures) console.log('FAIL', f);
console.log(`${pass}/${total} passed`);
process.exit(pass === total ? 0 : 1);
