
'use client';

import { useState, useEffect } from 'react';
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardFooter } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Trash2, ShoppingCart, ArrowLeft, CreditCard, Tag, Minus, Plus, XCircle, Loader2, Globe, Wallet } from "lucide-react";
import Image from 'next/image';
import Link from 'next/link';
import { useCart, currencyDetails } from '@/context/cart-context';
import { minorUnits } from '@/lib/package-pricing';
import { useToast } from '@/hooks/use-toast';
import { Badge } from '@/components/ui/badge';
import { useUser, useFirestore, useMemoFirebase, useDoc, useCollection } from '@/firebase';
import { doc, updateDoc, arrayUnion, increment, collection, addDoc, serverTimestamp, query, where, getDocs, getDoc, writeBatch } from 'firebase/firestore';
import { useRouter } from 'next/navigation';
import { trackPixelEvent } from '@/components/analytics/FacebookPixel';

const getCourseCode = (courseId: string) => {
    switch (courseId) {
        case 'baslangic': return 'B';
        case 'konusma': return 'K';
        case 'gelisim': return 'G';
        case 'akademik': return 'A';
        case 'gcse': return 'GCSE';
        case 'grup': return 'GRUP';
        default: return '';
    }
}

export default function SepetPage() {
    const { 
        cartItems, updateQuantity, removeFromCart, cartTotal, 
        applyStandardDiscount, discountAmount, publicDiscountAmount, manualDiscountAmount, getItemDiscountPct, finalTotal, appliedCoupon, appliedCouponData, referrerId,
        removeCoupon, applyReferral, appliedReferralCode, removeReferral, clearCart, selectedCurrency, setSelectedCurrency, exchangeRates
    } = useCart();
    
    const [coupon, setCoupon] = useState('');
    const [referralInput, setReferralInput] = useState('');
    const { toast } = useToast();
    const { user } = useUser();
    const db = useFirestore();
    const router = useRouter();
    const [isProcessing, setIsProcessing] = useState(false);
    const [mounted, setMounted] = useState(false);
    
    // Auto-apply public campaign coupon
    const publicCouponsQuery = useMemoFirebase(() => db ? query(collection(db, 'coupons'), where('isPublicDisplay', '==', true), where('isActive', '==', true)) : null, [db]);
    const { data: publicCoupons } = useCollection(publicCouponsQuery);

    // Bakiye Logic
    const userDocRef = useMemoFirebase(() => (db && user?.uid) ? doc(db, 'users', user.uid) : null, [db, user?.uid]);
    const { data: userData } = useDoc(userDocRef);
    
    // SUSPENDED: Points Center & Wallet Balance is temporarily disabled
    const balanceGbp = 0;
    const [useBalance, setUseBalance] = useState(false);
    const balanceUsedGbp = useBalance ? Math.min(balanceGbp, finalTotal) : 0;
    const payableTotalGbp = finalTotal - balanceUsedGbp;

    useEffect(() => {
        setMounted(true);
        if (cartItems.length > 0) {
            trackPixelEvent('InitiateCheckout', {
                num_items: cartItems.length,
                value: finalTotal,
                currency: selectedCurrency
            });
        }
    }, []);

    const rate = exchangeRates[selectedCurrency];
    const hasRate = Number.isFinite(rate) && rate > 0;
    const currencies = Object.keys(currencyDetails).filter(code => exchangeRates[code] > 0 || code === selectedCurrency);
    const symbol = currencyDetails[selectedCurrency]?.symbol || selectedCurrency;
    const currency = selectedCurrency.toLowerCase();
    const items = cartItems.map(item => ({
        name: item.name,
        description: item.description,
        quantity: item.quantity,
        priceOriginalGbp: item.price,
        priceFinal: hasRate && cartTotal > 0 ? item.price * (1 - (discountAmount + balanceUsedGbp) / cartTotal) * rate : 0,
    }));
    // Stripe rounds each unit before multiplying by quantity.
    const amount = items.reduce((sum, item) => sum + minorUnits(item.priceFinal, currency) * item.quantity, 0)
        / minorUnits(1, currency);

    const formatPrice = (priceGbp: number) => {
        return hasRate ? (priceGbp * rate).toFixed(2) : '—';
    };

    const handleApplyNormalCoupon = async () => {
        if (!coupon) return;
        if (!db) return;
        
        try {
            const couponRef = doc(db, 'coupons', coupon.toUpperCase());
            const couponSnap = await getDoc(couponRef);
            
            if (couponSnap.exists() && couponSnap.data().isActive) {
                 const data = couponSnap.data();
                 
                 // Check if coupon is applicable to any item in cart
                 const isApplicable = cartItems.some(item => {
                     const [courseId] = item.id.split('-');
                     const lessonsCount = parseInt(item.description.split(' ')[0]) || 0;
                     
                     const c_ids = Array.isArray(data.applicableCourseIds) ? data.applicableCourseIds : (data.applicableCourseId ? [data.applicableCourseId] : []);
                     const courseMatches = c_ids.length === 0 || c_ids.includes(courseId);
                     
                     const c_pkgs = Array.isArray(data.applicablePackages) 
                         ? data.applicablePackages.map((p: any) => Number(p)) 
                         : (data.applicablePackage ? [Number(data.applicablePackage)] : []);
                     
                     const packageMatches = c_pkgs.length === 0 || c_pkgs.includes(Number(lessonsCount));
         
                     return courseMatches && packageMatches;
                 });
                 
                 if (!isApplicable) {
                     toast({
                         variant: 'destructive',
                         title: 'Kupon Geçersiz',
                         description: 'Bu indirim kodu sepetinizdeki ders veya paketler için geçerli değil.',
                     });
                     setCoupon('');
                     return;
                 }
                 
                 applyStandardDiscount({ ...data, code: couponSnap.id });
                 setCoupon('');
                 
                 let discountDisplay = '';
                 if (data.discountType === 'fixed_amount' && data.discountAmount) {
                     discountDisplay = `£${data.discountAmount}`;
                 } else {
                     discountDisplay = `%${((data.discountPct || 0)*100).toFixed(0)}`;
                 }

                 toast({
                     title: 'Kupon Uygulandı!',
                     description: `"${coupon.toUpperCase()}" koduyla ${discountDisplay} indirim kazandınız.`,
                     className: 'bg-green-500 text-white'
                 });
            } else {
                 toast({
                     variant: 'destructive',
                     title: 'Geçersiz Kupon',
                     description: 'Girdiğiniz indirim kodu geçerli değil veya süresi dolmuş.',
                 });
            }
        } catch (error) {
             console.error("Coupon fetch error:", error);
             toast({ variant: 'destructive', title: 'Hata', description: 'Kupon doğrulanırken hata oluştu.' });
        }
    }

    const handleApplyReferralCode = async () => {
        if (!referralInput) return;
        if (!db) return;
        if (!user) {
            toast({ variant: 'destructive', title: 'Giriş Gerekli', description: 'İndirim kodunu kullanabilmek için önce giriş yapmalısınız.' });
            return;
        }
        
        try {
            const usersRef = collection(db, 'users');
            const q = query(usersRef, where('referralCode', '==', referralInput.toUpperCase()));
            const querySnapshot = await getDocs(q);
            
            if (!querySnapshot.empty) {
                const referrerDoc = querySnapshot.docs[0];
                if (referrerDoc.id === user.uid) {
                    toast({ variant: 'destructive', title: 'Hata', description: 'Kendi davet kodunuzu kullanamazsınız.' });
                    return;
                }
                
                // %10 indirim uygula
                applyReferral(referralInput, 0.10, referrerDoc.id);
                toast({
                    title: 'Referans Kodu Uygulandı!',
                    description: `"${referralInput.toUpperCase()}" koduyla %10 indirim kazandınız!`,
                    className: 'bg-green-500 text-white'
                });
                return;
            }
            
            toast({
                variant: 'destructive',
                title: 'Geçersiz Kod',
                description: 'Girdiğiniz referans kodu bulunamadı.',
            })
        } catch (error) {
            console.error("Referral error:", error);
            toast({ variant: 'destructive', title: 'Hata', description: 'Kod kontrol edilirken bir hata oluştu.' });
        }
    }

    const handleCheckout = async (e?: React.FormEvent) => {
        e?.preventDefault();
        
        if (!user) {
            toast({ variant: 'destructive', title: 'Giriş Gerekli', description: 'Ödeme yapmak için giriş yapmalısınız.' });
            router.push('/login?redirect=/sepet');
            return;
        }
        if (!user.emailVerified) {
            toast({
                variant: 'destructive',
                title: 'E-posta Doğrulanmadı',
                description: 'Satın alma işlemine devam etmek için lütfen e-posta adresinizi doğrulayın.',
                duration: 8000
            });
            router.push('/ebeveyn-portali/ayarlar');
            return;
        }

        if (!db || !hasRate || isProcessing) return;
        setIsProcessing(true);

        try {
            const totalLessonsToAdd = cartItems.reduce((total, item) => {
                const lessonsText = item.description.split(' ')[0];
                const lessons = parseInt(lessonsText, 10) || 0;
                return total + (item.quantity * lessons);
            }, 0);

            const newPackages = cartItems.flatMap(item => {
                 const [courseId] = item.id.split('-');
                 const lessonsText = item.description.split(' ')[0];
                 const lessons = parseInt(lessonsText, 10) || 0;
                 const courseCode = getCourseCode(courseId);
                 return Array(item.quantity).fill(`${lessons}${courseCode}`);
            });

            const transactionRef = collection(db, "transactions");
            const txDoc = await addDoc(transactionRef, {
                userId: user.uid,
                userName: user.displayName || 'Veli',
                userEmail: user.email || '',
                amount,
                amountGbp: payableTotalGbp,
                currency: selectedCurrency,
                balanceUsedGbp: balanceUsedGbp,
                type: 'package',
                createdAt: serverTimestamp(),
                status: payableTotalGbp <= 0 ? 'completed' : 'pending',
                newPackages,
                totalLessonsToAdd,
                referrerId: referrerId || null,
                items,
            });

            if (payableTotalGbp <= 0) {
               // Call secure backend API to bypass client permission issues
               const response = await fetch('/api/checkout/zero-balance', {
                   method: 'POST',
                   headers: { 'Content-Type': 'application/json' },
                   body: JSON.stringify({
                       userId: user.uid,
                       referrerId: referrerId || null,
                       newPackages,
                       totalLessonsToAdd,
                       balanceUsedGbp
                   })
               });

               const data = await response.json();
               if (!response.ok) {
                   throw new Error(data.error || 'İşlem sunucuda onaylanamadı.');
               }

               clearCart();
               toast({ title: 'Tebrikler!', description: 'Siparişiniz başarıyla tamamlandı.', className: 'bg-green-500 text-white' });
               router.push('/ebeveyn-portali/paketlerim');
               return;
            }

            const res = await fetch('/api/checkout_sessions', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await user.getIdToken()}` },
                body: JSON.stringify({
                    transactionId: txDoc.id,
                    couponCode: appliedCoupon,
                    referralCode: appliedReferralCode,
                    testEventCode: sessionStorage.getItem('fb_test_event_code') || ''
                })
            });
            
            const data = await res.json();
            if (data.url) {
                clearCart();
                window.location.href = data.url;
            } else {
                toast({ variant: 'destructive', title: 'Stripe Hatası', description: data.error || 'Ödeme sayfasına yönlendirilemedi.' });
                setIsProcessing(false);
            }

        } catch (error: any) {
            console.error("Checkout error:", error);
            toast({ variant: 'destructive', title: 'Hata', description: `Sistem Hatası: ${error.message}` });
        } finally {
            setIsProcessing(false);
        }
    };

    if (!mounted) {
        return <div className="flex h-screen items-center justify-center"><Loader2 className="animate-spin" /></div>;
    }

    return (
        <div className="bg-muted/30 min-h-[calc(100vh-80px)] py-12 px-4 sm:px-6 lg:px-8">
            <div className="container max-w-5xl mx-auto">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-8">
                    <div className="flex items-center gap-4">
                        <ShoppingCart className="w-8 h-8 text-primary" />
                        <h1 className="text-3xl md:text-4xl font-bold text-gray-800">
                            Güvenli Ödeme Çıkışı
                        </h1>
                    </div>
                    <div className="space-y-1.5 sm:min-w-56">
                        <Label htmlFor="checkout-currency" className="flex items-center gap-1.5">
                            <Globe className="h-4 w-4" /> Ödeme para birimi
                        </Label>
                        <Select value={selectedCurrency} onValueChange={setSelectedCurrency} disabled={isProcessing}>
                            <SelectTrigger id="checkout-currency" className="bg-white"><SelectValue /></SelectTrigger>
                            <SelectContent>
                                {currencies.map(code => (
                                    <SelectItem key={code} value={code}>{code} · {currencyDetails[code].name}</SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                        {!hasRate && <p role="status" className="text-sm text-amber-800">Kur bilgisi bekleniyor. Başka bir para birimi seçebilirsiniz.</p>}
                    </div>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-3 gap-8 lg:gap-12">
                        <div className="lg:col-span-2">
                            <Card>
                                <CardHeader>
                                    <CardTitle>Sepetinizdeki Ürünler ({cartItems.length})</CardTitle>
                                </CardHeader>
                                <CardContent className="divide-y">
                                    {cartItems.length > 0 ? (
                                        cartItems.map(item => (
                                            <div key={item.id} className="flex flex-col sm:flex-row items-start gap-6 py-4">

                                                <div className="flex-1">
                                                    <h3 className="font-semibold text-lg">{item.name}</h3>
                                                    <p className="text-sm text-muted-foreground">{item.description}</p>
                                                    <div className="flex items-center gap-2 mt-3">
                                                        <Label htmlFor={`quantity-${item.id}`}>Miktar:</Label>
                                                        <div className="flex items-center gap-1 border rounded-md">
                                                            <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => updateQuantity(item.id, item.quantity - 1)} disabled={item.quantity <= 1}>
                                                                <Minus className="h-4 w-4"/>
                                                            </Button>
                                                            <Input
                                                                id={`quantity-${item.id}`}
                                                                type="number"
                                                                value={item.quantity}
                                                                readOnly
                                                                className="h-8 w-12 text-center border-0 focus-visible:ring-0"
                                                            />
                                                            <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => updateQuantity(item.id, item.quantity + 1)}>
                                                                <Plus className="h-4 w-4"/>
                                                            </Button>
                                                        </div>
                                                    </div>
                                                </div>
                                                <div className="flex flex-col items-end gap-2 ml-auto">
                                                    {getItemDiscountPct && getItemDiscountPct(item) > 0 ? (
                                                        <>
                                                            <p className="font-bold text-sm text-red-500 line-through opacity-60">
                                                                {symbol}{formatPrice(item.price * item.quantity)}
                                                            </p>
                                                            <p className="font-black text-xl text-green-600">
                                                                {symbol}{formatPrice(item.price * item.quantity * (1 - getItemDiscountPct(item)))}
                                                            </p>
                                                        </>
                                                    ) : (
                                                        <p className="font-bold text-lg">
                                                            {symbol}{formatPrice(item.price * item.quantity)}
                                                        </p>
                                                    )}
                                                    <Button variant="ghost" size="icon" className="text-muted-foreground hover:text-destructive h-8 w-8" onClick={() => removeFromCart(item.id)}>
                                                        <Trash2 className="h-4 w-4" />
                                                    </Button>
                                                </div>
                                            </div>
                                        ))
                                    ) : (
                                        <div className="text-center py-12 text-muted-foreground">
                                            <ShoppingCart className="w-12 h-12 mx-auto mb-4" />
                                            <p>Sepetiniz şu anda boş.</p>
                                        </div>
                                    )}
                                </CardContent>
                            </Card>
                            <Button variant="link" asChild className="mt-4 text-primary">
                                <Link href="/kurslar">
                                    <ArrowLeft className="mr-2" />
                                    Alışverişe Devam Et
                                </Link>
                            </Button>
                        </div>

                        <div className="lg:col-span-1">
                            <Card className="sticky top-28">
                                <CardHeader>
                                    <CardTitle>Sipariş Özeti</CardTitle>
                                </CardHeader>
                                <CardContent className="space-y-4">
                                    <div className="space-y-2">
                                        <div className="flex justify-between">
                                            <span>Ara Toplam</span>
                                            <span>{symbol}{formatPrice(cartTotal)}</span>
                                        </div>
                                        {publicDiscountAmount > 0 && (
                                            <div className="flex justify-between text-green-600 font-bold text-sm">
                                                <span>Site İndirimi</span>
                                                <span>-{symbol}{formatPrice(publicDiscountAmount)}</span>
                                            </div>
                                        )}
                                        {manualDiscountAmount > 0 && (
                                            <div className="flex justify-between text-green-600 font-bold text-sm bg-green-50 p-1.5 rounded -mx-1.5 px-1.5">
                                                <span>Kupon İndirimi</span>
                                                <span>-{symbol}{formatPrice(manualDiscountAmount)}</span>
                                            </div>
                                        )}
                                        {discountAmount > (publicDiscountAmount + manualDiscountAmount) + 0.01 && (
                                            <div className="flex justify-between text-green-600 font-bold text-sm">
                                                <span>Ek İndirimler</span>
                                                <span>-{symbol}{formatPrice(discountAmount - (publicDiscountAmount + manualDiscountAmount))}</span>
                                            </div>
                                        )}
                                        {balanceUsedGbp > 0 && (
                                            <div className="flex justify-between text-orange-600 font-bold">
                                                <span>Bakiye Kullanımı</span>
                                                <span>-{symbol}{formatPrice(balanceUsedGbp)}</span>
                                            </div>
                                        )}
                                        <Separator />
                                        <div className="flex justify-between font-black text-xl text-primary">
                                            <span>Ödenecek Tutar</span>
                                            <span>{symbol}{hasRate ? amount.toFixed(2) : '—'}</span>
                                        </div>
                                    </div>
                                    <Separator />
                                    <div className="space-y-4">
                                        {appliedCoupon && (
                                            <div className="flex items-center justify-between gap-2">
                                                <Badge>
                                                    <Tag className="w-3 h-3 mr-1"/>
                                                    Kupon: {appliedCoupon} {appliedCouponData?.discountType === 'fixed_amount' 
                                                        ? `(${symbol}${formatPrice(appliedCouponData.discountAmount || 0)})` 
                                                        : `(%${((appliedCouponData?.discountPct || 0) * 100).toFixed(0)})`}
                                                </Badge>
                                                <Button variant="ghost" size="icon" className="h-6 w-6 text-muted-foreground hover:text-destructive" onClick={removeCoupon}>
                                                    <XCircle className="w-4 h-4"/>
                                                </Button>
                                            </div>
                                        )}
                                        {!appliedCoupon && (
                                            <div className="space-y-2">
                                                <Label htmlFor="coupon">İndirim Kodu</Label>
                                                <div className="flex gap-2">
                                                    <Input id="coupon" placeholder="İndirim kodu girin" value={coupon} onChange={(e) => setCoupon(e.target.value)} />
                                                    <Button variant="outline" onClick={handleApplyNormalCoupon} disabled={!coupon}>Uygula</Button>
                                                </div>
                                            </div>
                                        )}

                                        <Separator />

                                        {appliedReferralCode ? (
                                            <div className="flex items-center justify-between gap-2">
                                                <Badge variant="secondary" className="bg-green-100 text-green-800 hover:bg-green-200">
                                                    <Tag className="w-3 h-3 mr-1"/>
                                                    {appliedReferralCode} (%10 Davet)
                                                </Badge>
                                                <Button variant="ghost" size="icon" className="h-6 w-6 text-muted-foreground hover:text-destructive" onClick={removeReferral}>
                                                    <XCircle className="w-4 h-4"/>
                                                </Button>
                                            </div>
                                        ): (
                                            <div className="space-y-2">
                                                <Label htmlFor="referral">Referans Kodu</Label>
                                                <div className="flex gap-2">
                                                    <Input id="referral" placeholder="Arkadaş kodu girin" value={referralInput} onChange={(e) => setReferralInput(e.target.value)} />
                                                    <Button variant="outline" onClick={handleApplyReferralCode} disabled={!referralInput}>Uygula</Button>
                                                </div>
                                            </div>
                                        )}

                                        <Separator />

                                        {balanceGbp > 0 && (
                                            <div className="space-y-3 bg-slate-50 p-4 rounded-xl border">
                                                <div className="flex justify-between items-center text-sm">
                                                    <span className="font-bold flex items-center gap-1.5"><Wallet className="w-4 h-4 text-primary"/> Cüzdan Bakiyesi</span>
                                                    <span className="font-bold">{symbol}{formatPrice(balanceGbp)}</span>
                                                </div>
                                                {useBalance ? (
                                                    <Button variant="secondary" className="w-full text-xs font-bold border-red-200 text-red-600 hover:bg-red-50 hover:text-red-700" onClick={() => setUseBalance(false)}>
                                                        Bakiyeyi İptal Et
                                                    </Button>
                                                ) : (
                                                    <Button variant="default" className="w-full text-xs font-bold" onClick={() => setUseBalance(true)}>
                                                        Bakiyemi Kullan
                                                    </Button>
                                                )}
                                            </div>
                                        )}
                                    </div>
                                </CardContent>
                                <CardFooter className="flex-col gap-2">
                                    <Button className="w-full text-lg h-12 bg-indigo-600 hover:bg-indigo-700 text-white font-bold" disabled={cartItems.length === 0 || isProcessing || !hasRate} onClick={handleCheckout}>
                                        {isProcessing ? <Loader2 className="animate-spin mr-2" /> : <CreditCard className="mr-2" />}
                                        {isProcessing ? 'Yönlendiriliyor...' : 'Stripe ile Güvenli Öde'}
                                    </Button>
                                    <p className="text-center text-xs leading-5 text-slate-600">
                                        Ödeme seçenekleri ülkenize ve para birimine göre değişir. Banka onayı gereken ödemelerde dersler onaydan sonra eklenir.
                                    </p>
                                </CardFooter>
                            </Card>
                        </div>
                    </div>
            </div>
        </div>
    );
}
