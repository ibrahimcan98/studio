'use client';

import { useUser, useFirestore, useCollection, useDoc, useMemoFirebase } from '@/firebase';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useState, useMemo, Suspense } from 'react';
import { Loader2, Package, ArrowLeft, User, Plus, ShoppingCart, History, Calendar, PlayCircle, CreditCard, ChevronRight, BookOpen, Gift, Users, AlertCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { collection, doc, writeBatch, getDoc, updateDoc, increment, arrayRemove, arrayUnion, query, where, getDocs } from 'firebase/firestore';
import { COURSES, Course, getCourseByCode } from '@/data/courses';
import Link from 'next/link';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from '@/hooks/use-toast';
import { GroupCoursePackage } from '@/types/group-classes';
import { formatInTimeZone } from 'date-fns-tz';
import { tr } from 'date-fns/locale';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { currencyDetails, useCart } from '@/context/cart-context';
import { Progress } from '@/components/ui/progress';
import { format } from 'date-fns';
import { trackPixelEvent } from '@/components/analytics/FacebookPixel';

const BOOK_IMAGE = "https://images.unsplash.com/photo-1544716278-ca5e3f4abd8c?q=80&w=200&h=200&auto=format&fit=crop";



function PaketlerimPageContent() {
    const { user, loading: userLoading } = useUser();
    const router = useRouter();
    const searchParams = useSearchParams();
    const db = useFirestore();
    const { toast } = useToast();
    const { addToCart } = useCart();

    const [isVerifyingPayment, setIsVerifyingPayment] = useState(false);
    const [isAssignDialogOpen, setIsAssignDialogOpen] = useState(false);
    const [isGroupAssignDialogOpen, setIsGroupAssignDialogOpen] = useState(false);
    const [isAssigning, setIsAssigning] = useState(false);
    const [selectedPackageToAssign, setSelectedPackageToAssign] = useState<string>('');
    const [childToAssign, setChildToAssign] = useState<string>('');
    const [amountToAssign, setAmountToAssign] = useState<number>(0);
    
    // Group course specific state
    const [selectedGroupPackageId, setSelectedGroupPackageId] = useState<string>('');

    const groupPackagesRef = useMemoFirebase(() => {
        if (!db || !user?.uid) return null;
        return query(collection(db, 'groupCoursePackages'), where('status', '==', 'published'));
    }, [db, user?.uid]);
    const { data: availableGroupPackages } = useCollection(groupPackagesRef);

    const availableGroupSessionsRef = useMemoFirebase(() => {
        if (!db || !availableGroupPackages || availableGroupPackages.length === 0) return null;
        const ids = availableGroupPackages.map((p: any) => p.id).slice(0, 10);
        return query(collection(db, 'groupCourseSessions'), where('packageId', 'in', ids));
    }, [db, availableGroupPackages]);
    const { data: availableGroupSessionsRaw } = useCollection(availableGroupSessionsRef);

    const availableGroupSessions = useMemo(() => {
        if (!availableGroupSessionsRaw) return [];
        return [...availableGroupSessionsRaw].sort((a: any, b: any) => (a.startTime?.seconds || 0) - (b.startTime?.seconds || 0));
    }, [availableGroupSessionsRaw]);
    const userDocRef = useMemoFirebase(() => {
        if (!db || !user?.uid) return null;
        return doc(db, 'users', user.uid);
    }, [db, user?.uid]);

    const { data: userData, isLoading: userDataLoading } = useDoc(userDocRef);

    const childrenRef = useMemoFirebase(() => {
        if (!db || !user?.uid) return null;
        return collection(db, 'users', user.uid, 'children');
    }, [db, user?.uid]);
    const { data: children, isLoading: childrenLoading } = useCollection(childrenRef);

    const userTransactionsQuery = useMemoFirebase(() => {
        if (!db || !user?.uid) return null;
        return query(collection(db, 'transactions'), where('userId', '==', user.uid));
    }, [db, user?.uid]);

    const { data: transactionsRaw, isLoading: transactionsLoading } = useCollection(userTransactionsQuery);
    
    // Sort transactions locally to avoid needing a complex composite index
    const transactions = useMemo(() => {
        if (!transactionsRaw) return [];
        return [...transactionsRaw]
            // Hide abandoned carts while showing orders submitted to the bank.
            .filter(t => t.status !== 'pending' || ['processing', 'failed'].includes(t.stripePaymentStatus))
            .sort((a: any, b: any) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0));
    }, [transactionsRaw]);

    // Fetch Group Course Enrollments
    const groupEnrollmentsRef = useMemoFirebase(() => {
        if (!db || !user?.uid) return null;
        return query(collection(db, 'groupCourseEnrollments'), where('parentId', '==', user.uid));
    }, [db, user?.uid]);
    const { data: groupEnrollments } = useCollection(groupEnrollmentsRef);

    // Fetch Group Packages corresponding to the enrollments
    const enrolledPackageIds = useMemo(() => {
        if (!groupEnrollments) return [];
        return [...new Set(groupEnrollments.map((e: any) => e.packageId))];
    }, [groupEnrollments]);

    const enrolledGroupPackagesRef = useMemoFirebase(() => {
        if (!db || enrolledPackageIds.length === 0) return null;
        // Firestore 'in' query has a max of 10 items, this is fine for now
        return query(collection(db, 'groupCoursePackages'), where('__name__', 'in', enrolledPackageIds.slice(0, 10)));
    }, [db, enrolledPackageIds]);
    const { data: enrolledGroupPackages } = useCollection(enrolledGroupPackagesRef);

    // Fetch Announcements for enrolled packages
    const groupAnnouncementsRef = useMemoFirebase(() => {
        if (!db || enrolledPackageIds.length === 0) return null;
        return query(collection(db, 'groupAnnouncements'), where('packageId', 'in', enrolledPackageIds.slice(0, 10)));
    }, [db, enrolledPackageIds]);
    const { data: groupAnnouncementsRaw } = useCollection(groupAnnouncementsRef);

    const groupAnnouncements = useMemo(() => {
        if (!groupAnnouncementsRaw) return [];
        return [...groupAnnouncementsRaw].sort((a: any, b: any) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0));
    }, [groupAnnouncementsRaw]);

    useEffect(() => {
        if (!userLoading && !user) {
            router.push('/login');
        }
    }, [user, userLoading, router]);



    useEffect(() => {
        const sessionId = searchParams.get('session_id');
        const isSuccess = searchParams.get('success') === 'true';

        if (!sessionId || !isSuccess || !user || !db || !userDocRef) return;

        let isMounted = true;
        
        const verifyPayment = async () => {
            setIsVerifyingPayment(true);
            try {
                const res = await fetch('/api/verify_payment', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await user.getIdToken()}` },
                    body: JSON.stringify({ session_id: sessionId })
                });

                const data = await res.json();
                if (!isMounted) return;
                if (!res.ok) throw new Error('Ödeme doğrulanamadı.');

                if (data.success) {
                    toast({ 
                        title: 'Ödeme Alındı!', 
                        description: data.fulfilled ? 'Dersleriniz hesabınıza eklendi.' : 'Ödemeniz alındı. Hesabınız güncelleniyor.',
                        className: 'bg-green-500 text-white font-bold' 
                    });

                    // Meta Tracking (Browser Pixel)
                    trackPixelEvent('Purchase', {
                        // We use the Stripe session ID as event_id for deduplication
                    }, { eventID: sessionId });
                } else if (data.status === 'processing') {
                    toast({
                        title: 'Ödeme onayı bekleniyor',
                        description: 'Ödeme onaylanınca dersleriniz otomatik olarak eklenecek. Aynı paket için tekrar sipariş vermeyin.',
                    });
                } else {
                    toast({ variant: 'destructive', title: 'Ödeme tamamlanamadı', description: 'Bu sipariş için ders eklenmedi.' });
                }
            } catch {
                if (isMounted) toast({
                    title: 'Ödeme durumu doğrulanamadı',
                    description: 'Tekrar ödeme yapmadan önce satın alma geçmişinizi kontrol edin.',
                });
            } finally {
                if (isMounted) {
                    setIsVerifyingPayment(false);
                    router.replace('/ebeveyn-portali/paketlerim');
                }
            }
        };

        verifyPayment();
        return () => { isMounted = false; };
    }, [searchParams, user, db, userDocRef, router, toast]);

    const handleAssignPackage = async () => {
        if (!db || !user || !userDocRef || !userData || !selectedPackageToAssign || !childToAssign || amountToAssign <= 0) return;
    
        const childDocRef = doc(db, 'users', user.uid, 'children', childToAssign);
        const childSnap = await getDoc(childDocRef);
        const lessonsInPackage = parseInt(selectedPackageToAssign.replace(/\D/g, ''), 10) || 4; // 'grup4' will have 4
        let prefix = selectedPackageToAssign.replace(/[0-9]/g, '');
        if (prefix === '' || prefix === 'GRUP') prefix = 'grup'; // Normalization for legacy packages

        // Check if it's a group assignment
        if (prefix === 'grup') {
            if (!selectedGroupPackageId) {
                toast({ variant: 'destructive', title: 'Hata', description: 'Lütfen atama yapılacak grup sınıfını seçin.' });
                return;
            }
            setIsAssigning(true);
            const batch = writeBatch(db);

            // Fetch upcoming sessions to determine credits to deduct
            const sessionsQuery = query(collection(db, 'groupCourseSessions'), where('packageId', '==', selectedGroupPackageId));
            const sessionsSnap = await getDocs(sessionsQuery);
            const now = new Date();
            let upcomingCount = 0;
            sessionsSnap.forEach(snap => {
                if (snap.data().startTime?.toDate() > now) upcomingCount++;
            });
            const creditsToDeduct = upcomingCount > 0 ? upcomingCount : (amountToAssign || lessonsInPackage);
            
            if (lessonsInPackage < creditsToDeduct) {
                toast({ variant: 'destructive', title: 'Yetersiz Kredi', description: `Bu işlem için ${creditsToDeduct} kredi gerekiyor, ancak paketinizde ${lessonsInPackage} kredi var.` });
                setIsAssigning(false);
                return;
            }

            // Create enrollment
            const enrollmentRef = doc(collection(db, 'groupCourseEnrollments'));
            batch.set(enrollmentRef, {
                packageId: selectedGroupPackageId,
                studentId: childToAssign,
                parentId: user.uid,
                paymentStatus: 'paid',
                enrolledAt: new Date()
            });

            // Increment enrolled count
            const groupPackageRef = doc(db, 'groupCoursePackages', selectedGroupPackageId);
            batch.update(groupPackageRef, {
                enrolledCount: increment(1)
            });

            // Update Parent (deduct credits instead of removing the whole token if there are remaining credits)
            const remainingLessons = lessonsInPackage - creditsToDeduct;
            const updatedPackages = [...(userData.enrolledPackages || [])];
            const indexToRemove = updatedPackages.indexOf(selectedPackageToAssign);
            if (indexToRemove !== -1) {
                if (remainingLessons > 0) {
                    updatedPackages[indexToRemove] = `${remainingLessons}GRUP`;
                } else {
                    updatedPackages.splice(indexToRemove, 1);
                }
            }
            batch.update(userDocRef, {
                enrolledPackages: updatedPackages
            });

            try {
                await batch.commit();
                toast({ title: 'Gruba Kayıt Başarılı!', description: `Öğrenci grup sınıfına başarıyla eklendi.`, className: 'bg-purple-600 text-white' });
            } catch (error) {
                toast({ variant: 'destructive', title: 'Hata', description: 'Kayıt sırasında hata oluştu.' });
            } finally {
                setIsAssigning(false);
                setIsAssignDialogOpen(false);
                setIsGroupAssignDialogOpen(false);
                setSelectedPackageToAssign('');
                setChildToAssign('');
                setSelectedGroupPackageId('');
            }
            return;
        }

        if (childSnap.exists() && childSnap.data()?.assignedPackage && (childSnap.data()?.remainingLessons || 0) > 0) {
            const currentPackage = childSnap.data().assignedPackage;
            const currentPrefix = currentPackage.replace(/[0-9]/g, '');
            if (currentPrefix !== prefix) {
                toast({
                    variant: 'destructive',
                    title: 'Atama Hatası',
                    description: `Bu çocuğun zaten ${childSnap.data().assignedPackageName} kursu var. Farklı türde bir kurs atayamazsınız.`,
                });
                return;
            }
        }
    
        if (isNaN(lessonsInPackage) || lessonsInPackage <= 0) {
            toast({ variant: 'destructive', title: 'Geçersiz Kurs', description: 'Seçilen kursun ders sayısı geçersiz.' });
            return;
        }

        const course = getCourseByCode(selectedPackageToAssign);
        if (!course) {
             toast({ variant: 'destructive', title: 'Atama Hatası', description: 'Kurs bilgisi geçersiz.' });
            return;
        };

        setIsAssigning(true);

        const batch = writeBatch(db);
        const remainder = lessonsInPackage - amountToAssign;
        
        // Update Child
        batch.update(childDocRef, {
            assignedPackage: `${prefix}${amountToAssign}`, // We might want to keep the origin code or just a prefix
            assignedPackageName: course.title,
            remainingLessons: increment(amountToAssign),
            finishedPackage: null,
        });

        // Update Parent
        const updatedPackages = [...(userData.enrolledPackages || [])];
        const indexToRemove = updatedPackages.indexOf(selectedPackageToAssign);
        if (indexToRemove !== -1) {
            updatedPackages.splice(indexToRemove, 1);
            if (remainder > 0) {
                updatedPackages.push(`${prefix}${remainder}`);
            }
        }

        batch.update(userDocRef, {
            enrolledPackages: updatedPackages,
            remainingLessons: increment(-amountToAssign)
        });
        
        try {
            await batch.commit();
            toast({
                title: 'Kurs Atandı!',
                description: `${course.title} kursundan ${amountToAssign} ders başarıyla atandı.`,
                className: 'bg-green-500 text-white'
            });
        } catch (error) {
            console.error("Package assignment error: ", error);
            toast({
                variant: 'destructive',
                title: 'Hata',
                description: 'Kurs atanırken bir sorun oluştu.'
            });
        } finally {
            setIsAssigning(false);
            setIsAssignDialogOpen(false);
            setSelectedPackageToAssign('');
            setChildToAssign('');
            setAmountToAssign(0);
        }
    };
    
    const handleBuyAgain = (packageCode: string) => {
        const course = getCourseByCode(packageCode);
        const lessons = parseInt(packageCode.replace(/\D/g, ''), 10);
        
        if (!course || !lessons) {
            toast({ variant: 'destructive', title: 'Hata', description: 'Kurs bilgisi bulunamadı.' });
            return;
        }

        const pkg = course.pricing.packages.find(p => p.lessons === lessons);
        if (!pkg) {
            toast({ variant: 'destructive', title: 'Hata', description: 'Fiyat bilgisi bulunamadı.' });
            return;
        }

        addToCart({
            id: `${course.id}-${pkg.lessons}`,
            name: course.title,
            description: `${pkg.lessons} derslik kurs`,
            price: pkg.price,
            quantity: 1,
            image: BOOK_IMAGE
        });

        toast({
            title: "✅ Sepete Eklendi!",
            description: `${course.title} (${pkg.lessons} ders) sepetinize eklendi.`,
            className: "bg-green-600 text-white border-none shadow-2xl",
            action: (
                <Button 
                    variant="outline" 
                    size="sm" 
                    className="bg-white text-green-600 hover:bg-slate-100 font-bold border-none"
                    onClick={() => router.push('/sepet')}
                >
                    Sepete Git
                </Button>
            ),
        });
    };
    
    const unassignedPackages: string[] = userData?.enrolledPackages || [];
    const childrenWithoutPackages = children?.filter(c => !c.assignedPackage || (c.remainingLessons || 0) <= 0) || [];
    const totalUnassignedLessons = userData?.remainingLessons || 0;

    if (userLoading || userDataLoading || childrenLoading || transactionsLoading || isVerifyingPayment) {
        return (
            <div className="flex flex-col min-h-[calc(100vh-80px)] items-center justify-center space-y-4">
                <Loader2 className="h-16 w-16 animate-spin text-primary" />
                {isVerifyingPayment && <p className="text-lg font-bold text-slate-800 animate-pulse">Ödeme durumunuz kontrol ediliyor…</p>}
            </div>
        );
    }
    
    const lessonsInSelectedPackage = selectedPackageToAssign 
        ? parseInt(selectedPackageToAssign.replace(/\D/g, ''), 10) || 0
        : 0;

    return (
        <div className="flex-1 w-full max-w-full space-y-4 sm:space-y-8 p-2 sm:p-6 lg:p-8 pt-6 bg-slate-50 min-h-screen">
                <div className="flex items-center gap-4">
                    <Button variant="outline" size="icon" className="h-10 w-10 bg-white border-slate-200" onClick={() => router.push('/ebeveyn-portali')} >
                        <ArrowLeft className="h-5 w-5 text-slate-600" />
                    </Button>
                    <div>
                        <h2 className="text-xl sm:text-2xl md:text-3xl font-black tracking-tight text-slate-900">Kurslarım</h2>
                        <p className="text-slate-500 font-medium text-sm sm:text-base">
                            Satın aldığınız kursları yönetin ve çocuklarınıza atayın.
                        </p>
                    </div>
                </div>

                {transactions.some(tx => tx.stripePaymentStatus === 'processing') && (
                    <div role="status" className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950">
                        <p className="font-bold">Onay bekleyen ödemeniz var</p>
                        <p>Havale seçtiyseniz Stripe’ın ödeme talimatlarını izleyin. Ödeme onaylandığında dersleriniz otomatik olarak eklenecek. Aynı paket için tekrar sipariş vermeyin.</p>
                    </div>
                )}

                <div className="grid gap-8 lg:grid-cols-3">
                    
                    {/* SOL KOLON: ÇOCUKLAR VE PAKETLER */}
                    <div className="lg:col-span-2 space-y-8">
                        
                        {/* ÇOCUKLARIM VE AKTİF KURSLARI */}
                        <Card className="border-none shadow-xl bg-white rounded-[24px] overflow-hidden">
                            <CardHeader className="bg-slate-50/50 border-b pb-6 px-3 sm:px-6 md:px-8 pt-8">
                                <CardTitle className='flex items-center gap-3 text-2xl'><User className="text-primary w-6 h-6" /> Çocuklarım ve Kursları</CardTitle>
                                <CardDescription className="text-sm font-medium mt-1">
                                    Çocuklarınızın aktif ders durumlarını buradan izleyebilirsiniz.
                                </CardDescription>
                            </CardHeader>
                            <CardContent className="p-4 sm:p-6 md:p-8">
                                {children && children.length > 0 ? (
                                    <div className="grid gap-6">
                                        {children.map((child: any) => {
                                            const initialLessonsForActivePackage = child.assignedPackage ? (parseInt(child.assignedPackage.replace(/\D/g, ''), 10) || child.remainingLessons) : 0;
                                            const progressPercent = initialLessonsForActivePackage > 0 ? ((initialLessonsForActivePackage - child.remainingLessons) / initialLessonsForActivePackage) * 100 : 0;
                                            
                                            const displayName = child.assignedPackageName?.includes('[Önceki:') 
                                                ? child.assignedPackageName.split('[Önceki:')[1].replace(']', '').trim() 
                                                : child.assignedPackageName;

                                            return (
                                            <div key={child.id} className="p-6 border border-slate-100 rounded-[20px] bg-white hover:border-slate-300 transition-all shadow-sm group">
                                                <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-6">
                                                    <div className='flex gap-4 items-center'>
                                                        <div className="w-14 h-14 rounded-full bg-slate-100 flex items-center justify-center text-slate-400 font-black text-xl">
                                                            {child.firstName.charAt(0)}
                                                        </div>
                                                        <div>
                                                            <h3 className="font-bold text-xl text-slate-900">{child.firstName}</h3>
                                                            <p className="text-sm text-slate-500 font-medium">{child.age} Yaş</p>
                                                        </div>
                                                    </div>

                                                    <div className="flex-1 w-full lg:w-auto px-0 lg:px-8 border-t lg:border-t-0 lg:border-l pt-4 lg:pt-0 border-slate-100">
                                                        {child.assignedPackage && child.remainingLessons > 0 ? (
                                                            <div className="space-y-3">
                                                                <div className="flex flex-col sm:flex-row sm:justify-between items-start sm:items-end gap-2 sm:gap-0">
                                                                    <div>
                                                                        <p className="text-secondary font-bold text-sm uppercase tracking-wide">Aktif Kurs</p>
                                                                        <p className="font-black text-slate-800 break-words line-clamp-2">{displayName}</p>
                                                                    </div>
                                                                    <div className="text-right">
                                                                        <span className="text-2xl font-black text-primary">{child.remainingLessons}</span>
                                                                        <span className="text-slate-500 font-bold ml-1">Kredi</span>
                                                                    </div>
                                                                </div>
                                                                <Progress value={progressPercent} className="h-2 bg-slate-100" />
                                                                <p className="text-xs font-bold text-slate-400 text-left sm:text-right">{initialLessonsForActivePackage} dersten {child.remainingLessons} ders kaldı</p>
                                                                <div className="pt-2">
                                                                    <Button asChild className="w-full font-bold shadow-md rounded-xl" variant="default">
                                                                        <Link href="/ebeveyn-portali/ders-planla">
                                                                            <Calendar className="w-4 h-4 mr-2" /> Ders Planla
                                                                        </Link>
                                                                    </Button>
                                                                </div>
                                                            </div>
                                                        ) : child.finishedPackage ? (
                                                            <div className='space-y-3 bg-slate-50 p-4 rounded-xl'>
                                                                 <p className="font-bold text-slate-600">Kurs Tükendi</p>
                                                                 <p className="text-sm text-slate-500 font-medium">{getCourseByCode(child.finishedPackage)?.title} kursundaki tüm dersler bitti.</p>
                                                                 <Button size="sm" onClick={() => handleBuyAgain(child.finishedPackage)} className="w-full font-bold">
                                                                    <ShoppingCart className='w-4 h-4 mr-2'/> Yeni Kurs Al
                                                                 </Button>
                                                            </div>
                                                        ) : (
                                                            <div className="bg-amber-50 rounded-xl p-4 border border-amber-100 flex flex-col items-start gap-2">
                                                                <p className="text-amber-800 font-bold">Kurs Atanmamış</p>
                                                                <p className="text-amber-700 text-sm">Çocuğunuzun derslere başlayabilmesi için havuzunuzdan kurs atayın.</p>
                                                                {unassignedPackages.length > 0 ? (
                                                                    <Button size="sm" onClick={() => {
                                                                        setChildToAssign(child.id);
                                                                        if (unassignedPackages.length > 0) {
                                                                            const pkg = unassignedPackages[0];
                                                                            setSelectedPackageToAssign(pkg);
                                                                            setAmountToAssign(parseInt(pkg.replace(/\D/g, ''), 10) || 0);
                                                                        }
                                                                        setIsAssignDialogOpen(true);
                                                                    }} className="bg-amber-500 hover:bg-amber-600 text-white font-bold w-full mt-1">
                                                                        Havuzdan Kurs Ata
                                                                    </Button>
                                                                ) : (
                                                                    <Button size="sm" variant="outline" asChild className="w-full mt-1 font-bold">
                                                                        <Link href="/kurslar">Kurs Satın Al <ChevronRight className="w-3 h-3 ml-1" /></Link>
                                                                    </Button>
                                                                )}
                                                            </div>
                                                        )}
                                                    </div>
                                                </div>
                                            </div>
                                        )})}
                                    </div>
                                ) : (
                                     <div className="text-center py-12 bg-slate-50 rounded-2xl border-2 border-dashed border-slate-200">
                                        <div className="w-16 h-16 bg-white rounded-full flex items-center justify-center mx-auto mb-4 border shadow-sm">
                                            <User className="w-8 h-8 text-slate-400" />
                                        </div>
                                        <h3 className="font-bold text-lg text-slate-900 mb-2">Henüz çocuk eklemediniz</h3>
                                        <p className="text-slate-500 font-medium mb-6">Kurs atayabilmek için ebeveyn portalından çocuk kaydı oluşturun.</p>
                                         <Button asChild className="font-bold rounded-xl shadow-md">
                                            <Link href="/ebeveyn-portali"><Plus className="w-4 h-4 mr-2" /> Çocuk Ekle</Link>
                                        </Button>
                                    </div>
                                )}
                            </CardContent>
                        </Card>

                        {/* SATIN ALMA GEÇMİŞİ */}
                        <Card className="border-none shadow-xl bg-white rounded-[24px] overflow-hidden">
                            <CardHeader className="bg-slate-50/50 border-b pb-6 px-8 pt-8">
                                <CardTitle className='flex items-center gap-3 text-xl'><History className="text-primary w-5 h-5" /> Satın Alma Geçmişi</CardTitle>
                            </CardHeader>
                            <CardContent className="p-0">
                                {transactions.length > 0 ? (
                                    <div className="overflow-x-auto max-h-[300px] overflow-y-auto">
                                        <table className="w-full">
                                            <thead>
                                                <tr className="border-b border-slate-100 bg-slate-50">
                                                    <th className="text-left font-bold text-slate-500 text-[10px] sm:text-xs py-4 px-1.5 sm:px-4 md:px-6">Tarih</th>
                                                    <th className="text-left font-bold text-slate-500 text-[10px] sm:text-xs py-4 px-1.5 sm:px-4 md:px-6">Kurs / İçerik</th>
                                                    <th className="text-right font-bold text-slate-500 text-[10px] sm:text-xs py-4 px-1.5 sm:px-4 md:px-6">Tutar</th>
                                                    <th className="text-right font-bold text-slate-500 text-[10px] sm:text-xs py-4 px-1.5 sm:px-4 md:px-6">Durum</th>
                                                </tr>
                                            </thead>
                                            <tbody>
                                                {transactions.map((tx: any) => (
                                                    <tr key={tx.id} className="border-b border-slate-50 last:border-0 hover:bg-slate-50/50 transition-colors">
                                                        <td className="py-4 px-1.5 sm:px-4 md:px-6 text-[10px] sm:text-sm font-medium text-slate-600">
                                                            {tx.createdAt ? format(tx.createdAt.toDate(), 'dd MMM yyyy', { locale: tr }) : '-'}
                                                        </td>
                                                        <td className="py-4 px-1.5 sm:px-4 md:px-6">
                                                            <div className="flex flex-col gap-1">
                                                                {tx.items?.map((item: any, i: number) => (
                                                                    <div key={i} className="flex flex-col">
                                                                        <span className="text-[10px] sm:text-sm font-bold text-slate-800 flex items-center gap-1.5 leading-tight">
                                                                            <BookOpen className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-slate-400 shrink-0" />
                                                                            {item.quantity}x {item.name}
                                                                        </span>
                                                                    </div>
                                                                ))}
                                                                {tx.totalLessonsToAdd && (
                                                                    <Badge variant="secondary" className="w-fit bg-indigo-50 text-indigo-700 border-none text-[9px] font-black mt-1">
                                                                        {tx.totalLessonsToAdd} TOPLAM DERS
                                                                    </Badge>
                                                                )}
                                                            </div>
                                                        </td>
                                                        <td className="py-4 px-1.5 sm:px-4 md:px-6 text-right font-black text-slate-800 text-[10px] sm:text-sm whitespace-nowrap">
                                                            <div className="flex flex-col items-end gap-1">
                                                                <span>
                                                                    {currencyDetails[tx.currency]?.symbol ?? (tx.amountEur !== undefined ? '€' : '£')}
                                                                    {(tx.amount !== undefined ? tx.amount : (tx.amountGbp || tx.amountEur || tx.amount || 0)).toFixed(2)}
                                                                </span>
                                                                {(tx.amount === 0 || tx.amountGbp === 0) && (
                                                                    <Badge variant="secondary" className="bg-green-50 text-green-600 border-green-100 text-[8px] sm:text-[9px] px-1 shadow-none">
                                                                        ÜCRETSİZ
                                                                    </Badge>
                                                                )}
                                                            </div>
                                                        </td>
                                                        <td className="py-4 px-1.5 sm:px-4 md:px-6 text-right">
                                                            {tx.stripePaymentStatus === 'processing' ? (
                                                                <Badge className="bg-amber-100 text-amber-900 border-none text-[10px]">Onay bekleniyor</Badge>
                                                            ) : tx.stripePaymentStatus === 'failed' ? (
                                                                <Badge className="bg-rose-100 text-rose-800 border-none text-[10px]">Başarısız</Badge>
                                                            ) : (
                                                                <Badge className="bg-emerald-100 text-emerald-700 border-none font-bold uppercase tracking-tight sm:tracking-wider text-[9px] sm:text-[10px] px-1 sm:px-2">Başarılı</Badge>
                                                            )}
                                                        </td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    </div>
                                ) : (
                                    <div className="text-center py-12 px-6">
                                        <CreditCard className="w-12 h-12 text-slate-300 mx-auto mb-4" />
                                        <p className="text-slate-500 font-bold">Henüz tamamlanmış bir satın alma işleminiz bulunmuyor.</p>
                                    </div>
                                )}
                            </CardContent>
                        </Card>

                    </div>


                    {/* SAĞ KOLON: HAVUZ VE YÖNETİM */}
                    <div className="space-y-8">
                        <Card className="border border-slate-200 shadow-sm bg-white rounded-[24px] overflow-hidden">
                            <CardHeader className="bg-slate-50/50 border-b pb-4 px-6 pt-6">
                                <CardTitle className='flex items-center gap-2 text-slate-800 text-lg'><Package className="w-5 h-5 text-indigo-500"/> Atanmamış Kurslar</CardTitle>
                            </CardHeader>
                            <CardContent className="p-6">
                                {(() => {
                                    const regularPackages = unassignedPackages.filter(pkg => {
                                        const normalizedPkg = /^\d+$/.test(pkg) ? `${pkg}GRUP` : pkg;
                                        return !normalizedPkg.toLowerCase().includes('grup');
                                    });
                                    const totalRegularLessons = regularPackages.reduce((acc: number, pkg: string) => acc + (parseInt(pkg.replace(/\D/g, ''), 10) || 0), 0);

                                    return (
                                        <>
                                            <div className="bg-slate-50 border border-slate-100 p-4 rounded-xl mb-6 flex justify-between items-center">
                                                <p className="text-slate-500 text-xs font-bold uppercase tracking-widest">Kredi Havuzu</p>
                                                <p className="text-2xl font-black text-indigo-600">{totalRegularLessons} <span className="text-sm font-bold text-slate-400">Ders</span></p>
                                            </div>
                                            {regularPackages.length > 0 ? (
                                        <div className='flex flex-col gap-2'>
                                            {Object.entries(regularPackages.reduce((acc: Record<string, number>, pkg: string) => {
                                                acc[pkg] = (acc[pkg] || 0) + 1; return acc;
                                            }, {})).map(([pkg, count], index: number) => {
                                                const course = getCourseByCode(pkg);
                                                const lessons = parseInt(pkg.replace(/\D/g, ''), 10);
                                                return (
                                                    <div key={`reg-${pkg}-${index}`} className="flex justify-between items-center bg-white p-3 rounded-lg border border-slate-100 shadow-sm">
                                                        <div className="flex items-center gap-2">
                                                            <PlayCircle className="w-4 h-4 text-indigo-400" />
                                                            <span className="font-bold text-slate-700 text-sm">
                                                                {count as number > 1 ? <span className="text-indigo-600 mr-1">{count as number}x</span> : null}
                                                                {course ? `${course.title}` : `Bilinmeyen`}
                                                            </span>
                                                        </div>
                                                        <Badge className="bg-indigo-50 text-indigo-700 hover:bg-indigo-100">{lessons} Ders</Badge>
                                                    </div>
                                                )
                                            })}

                                            {childrenWithoutPackages.length > 0 && (
                                                <Button className="w-full mt-4 bg-indigo-50 text-indigo-700 hover:bg-indigo-100 font-bold rounded-xl h-12 shadow-sm" onClick={() => {
                                                     const pkg = regularPackages[0];
                                                     setSelectedPackageToAssign(pkg);
                                                     setAmountToAssign(parseInt(pkg.replace(/\D/g, ''), 10) || 0);
                                                     setIsAssignDialogOpen(true);
                                                 }}>
                                                    <Plus className='mr-2 h-5 w-5' /> Şimdi Kurs Ata
                                                </Button>
                                            )}
                                        </div>
                                    ) : (
                                        <div className="text-center py-4">
                                            <p className='text-slate-500 font-medium text-sm mb-4'>Şu anda atama bekleyen yeni bir standart kursunuz bulunmuyor.</p>
                                            <Button asChild className="w-full font-bold rounded-xl shadow-sm border-slate-200 text-slate-700" variant="outline">
                                                <Link href="/kurslar">Yeni Kredi Satın Al</Link>
                                            </Button>
                                        </div>
                                    )}
                                    </>
                                    );
                                })()}
                            </CardContent>
                        </Card>

                        {(() => {
                            const groupPackages = unassignedPackages.filter(pkg => {
                                const normalizedPkg = /^\d+$/.test(pkg) ? `${pkg}GRUP` : pkg;
                                return normalizedPkg.toLowerCase().includes('grup');
                            });

                            const totalGroupLessons = groupPackages.reduce((acc: number, pkg: string) => {
                                const normalizedPkg = /^\d+$/.test(pkg) ? `${pkg}GRUP` : pkg;
                                return acc + (parseInt(normalizedPkg.replace(/\D/g, ''), 10) || 0);
                            }, 0);

                            if (groupPackages.length === 0) return null;

                            return (
                                <Card className="border border-purple-200 shadow-sm bg-white rounded-[24px] overflow-hidden mt-4">
                                    <CardHeader className="bg-purple-50/50 border-b border-purple-100 pb-4 px-6 pt-6">
                                        <CardTitle className='flex items-center gap-2 text-purple-900 text-lg'><Users className="w-5 h-5 text-purple-500"/> Grup Derslerim</CardTitle>
                                    </CardHeader>
                                    <CardContent className="p-6">
                                        <div className="bg-purple-50/50 border border-purple-100 p-4 rounded-xl mb-6 flex justify-between items-center">
                                            <p className="text-purple-600/80 text-xs font-bold uppercase tracking-widest">Kredi Havuzu</p>
                                            <p className="text-2xl font-black text-purple-700">{totalGroupLessons} <span className="text-sm font-bold text-purple-400">Ders</span></p>
                                        </div>
                                        <div className='flex flex-col gap-2'>
                                            {Object.entries(groupPackages.reduce((acc: Record<string, number>, pkg: string) => {
                                                acc[pkg] = (acc[pkg] || 0) + 1; return acc;
                                            }, {})).map(([pkg, count], index: number) => {
                                                const normalizedPkg = /^\d+$/.test(pkg) ? `${pkg}GRUP` : pkg;
                                                const course = getCourseByCode(normalizedPkg);
                                                const lessons = parseInt(normalizedPkg.replace(/\D/g, ''), 10);
                                                return (
                                                    <div key={`grp-${pkg}-${index}`} className="flex justify-between items-center bg-purple-50 p-3 rounded-lg border border-purple-100 shadow-sm">
                                                        <div className="flex items-center gap-2">
                                                            <PlayCircle className="w-4 h-4 text-purple-400" />
                                                            <span className="font-bold text-purple-900 text-sm">
                                                                {count as number > 1 ? <span className="text-purple-600 mr-1">{count as number}x</span> : null}
                                                                {course ? `${course.title}` : `Bilinmeyen Grup Dersi`}
                                                            </span>
                                                        </div>
                                                        <div className="flex items-center gap-2">
                                                            <Badge className="bg-purple-100 text-purple-700 hover:bg-purple-200">Grup Paketi ({lessons} Ders)</Badge>
                                                            {children && children.length > 0 && (
                                                                <Button size="sm" className="h-7 text-xs bg-purple-600 text-white hover:bg-purple-700 shadow-sm" onClick={() => {
                                                                    setSelectedPackageToAssign(pkg);
                                                                    setAmountToAssign(lessons);
                                                                    setIsGroupAssignDialogOpen(true);
                                                                }}>Planla</Button>
                                                            )}
                                                        </div>
                                                    </div>
                                                )
                                            })}
                                        </div>
                                    </CardContent>
                                </Card>
                            )
                        })()}

                        {/* ÖZEL DAVET HEDİYELERİ */}
                        {userData?.referralGifts && userData.referralGifts.filter((g: any) => g.type !== 'points').length > 0 && (
                            <Card className="border border-slate-200 shadow-sm bg-white rounded-[24px] overflow-hidden">
                                <CardHeader className="bg-slate-50/50 border-b pb-4 px-6 pt-6">
                                    <CardTitle className='flex items-center gap-2 text-slate-800 text-lg'><Gift className="w-5 h-5 text-emerald-500"/> Özel Davet Hediyeleri</CardTitle>
                                </CardHeader>
                                <CardContent className="p-6">
                                    <div className='flex flex-col gap-3 max-h-[240px] overflow-y-auto pr-2'>
                                        {userData.referralGifts.filter((g: any) => g.type !== 'points').map((gift: any, index: number) => (
                                            <div key={index} className="flex justify-between items-center bg-white p-3 rounded-lg border border-slate-100 shadow-sm">
                                                <div className="flex flex-col">
                                                    <span className="font-bold text-slate-700 text-sm">{gift.from} katılımıyla</span>
                                                    <span className="text-xs text-slate-500">
                                                        {gift.courseName?.includes('[Önceki:') 
                                                            ? gift.courseName.split('[Önceki:')[1].replace(']', '').trim() 
                                                            : gift.courseName} kursuna +1 ders eklendi
                                                    </span>
                                                </div>
                                                <Badge className="bg-emerald-50 text-emerald-700 border-none">Hediye</Badge>
                                            </div>
                                        ))}
                                    </div>
                                </CardContent>
                            </Card>
                        )}

                        {/* PUAN HEDİYELERİ */}
                        {userData?.referralGifts && userData.referralGifts.filter((g: any) => g.type === 'points').length > 0 && (
                            <Card className="border border-slate-200 shadow-sm bg-white rounded-[24px] overflow-hidden mt-4">
                                <CardHeader className="bg-slate-50/50 border-b pb-4 px-6 pt-6">
                                    <CardTitle className='flex items-center gap-2 text-slate-800 text-lg'><Gift className="w-5 h-5 text-amber-500"/> Puan Hediyeleri</CardTitle>
                                </CardHeader>
                                <CardContent className="p-6">
                                    <div className='flex flex-col gap-3 max-h-[240px] overflow-y-auto pr-2'>
                                        {userData.referralGifts.filter((g: any) => g.type === 'points').map((gift: any, index: number) => (
                                            <div key={index} className="flex justify-between items-center bg-white p-3 rounded-lg border border-slate-100 shadow-sm">
                                                <div className="flex flex-col">
                                                    <span className="font-bold text-slate-700 text-sm">500 Puan Kullanımı ile</span>
                                                    <span className="text-xs text-slate-500">
                                                        {gift.courseName?.includes('[Önceki:') 
                                                            ? gift.courseName.split('[Önceki:')[1].replace(']', '').trim() 
                                                            : gift.courseName} kursuna +1 ders eklendi
                                                    </span>
                                                </div>
                                                <Badge className="bg-amber-50 text-amber-700 border-none">Hediye</Badge>
                                            </div>
                                        ))}
                                    </div>
                                </CardContent>
                            </Card>
                        )}
                    </div>
                </div>



                <AlertDialog open={isAssignDialogOpen} onOpenChange={setIsAssignDialogOpen}>
                    <AlertDialogContent className="rounded-[24px] border-none shadow-2xl">
                        <AlertDialogHeader>
                            <AlertDialogTitle className="text-2xl font-black text-slate-900">Çocuğa Kurs Ata</AlertDialogTitle>
                            <AlertDialogDescription className="text-base text-slate-500 font-medium">
                               Havuzunuzdaki bir kursu seçerek uygun olan çocuğunuzun hesabına tanımlayın.
                            </AlertDialogDescription>
                        </AlertDialogHeader>
                        <div className='space-y-6 py-4'>
                            <div>
                                 <label htmlFor="package-assign-select" className='text-sm font-bold text-slate-700 uppercase tracking-widest'>Atanacak Kurs</label>
                                 <Select value={selectedPackageToAssign} onValueChange={(val) => {
                                      setSelectedPackageToAssign(val);
                                      setAmountToAssign(parseInt(val.replace(/\D/g, ''), 10) || 0);
                                  }}>
                                    <SelectTrigger id="package-assign-select" className="mt-2 h-14 rounded-xl border-slate-200 bg-slate-50 font-semibold focus:ring-primary focus:border-primary">
                                        <SelectValue placeholder="Kurs Seçin" />
                                    </SelectTrigger>
                                    <SelectContent className="rounded-xl border-none shadow-xl">
                                        {unassignedPackages
                                            .filter((pkg: string) => {
                                                const normalizedPkg = /^\d+$/.test(pkg) ? `${pkg}GRUP` : pkg;
                                                return !normalizedPkg.toLowerCase().includes('grup');
                                            })
                                            .map((pkg: string, index: number) => {
                                                const normalizedPkg = /^\d+$/.test(pkg) ? `${pkg}GRUP` : pkg;
                                                const course = getCourseByCode(normalizedPkg);
                                                const lessons = parseInt(normalizedPkg.replace(/\D/g, ''), 10);
                                                return (
                                                     <SelectItem key={`${pkg}-${index}`} value={pkg} className="py-3 font-semibold text-slate-700">{course?.title} ({lessons} ders)</SelectItem>
                                                )
                                        })}
                                    </SelectContent>
                                </Select>
                            </div>
                            <div>
                                <label htmlFor="child-assign-select" className='text-sm font-bold text-slate-700 uppercase tracking-widest'>Atanacak Çocuk</label>
                                 <Select value={childToAssign} onValueChange={setChildToAssign}>
                                    <SelectTrigger id="child-assign-select" className="mt-2 h-14 rounded-xl border-slate-200 bg-slate-50 font-semibold focus:ring-primary focus:border-primary">
                                        <SelectValue placeholder="Çocuk Seçin" />
                                    </SelectTrigger>
                                    <SelectContent className="rounded-xl border-none shadow-xl">
                                        {childrenWithoutPackages.map((child: any) => (
                                             <SelectItem key={child.id} value={child.id} className="py-3 font-semibold text-slate-700">{child.firstName}</SelectItem>
                                        ))}
                                    </SelectContent>
                                </Select>
                            </div>
                            
                            {selectedPackageToAssign.startsWith('grup') && (
                                <div>
                                    <label htmlFor="group-package-select" className='text-sm font-bold text-slate-700 uppercase tracking-widest'>Grup Sınıfı Seçin</label>
                                    <Select value={selectedGroupPackageId} onValueChange={setSelectedGroupPackageId}>
                                        <SelectTrigger id="group-package-select" className="mt-2 h-14 rounded-xl border-slate-200 bg-purple-50 font-semibold focus:ring-purple-500 focus:border-purple-500">
                                            <SelectValue placeholder="Uygun Grup Sınıfları" />
                                        </SelectTrigger>
                                        <SelectContent className="rounded-xl border-none shadow-xl">
                                            {availableGroupPackages?.filter((p: any) => p.enrolledCount < p.capacity).map((pkg: any) => (
                                                 <SelectItem key={pkg.id} value={pkg.id} className="py-3 font-semibold text-purple-900">
                                                    {pkg.title} (Kontenjan: {pkg.capacity - pkg.enrolledCount} boş)
                                                 </SelectItem>
                                            ))}
                                            {(!availableGroupPackages || availableGroupPackages.filter((p: any) => p.enrolledCount < p.capacity).length === 0) && (
                                                <div className="p-4 text-sm text-slate-500 italic text-center">Şu anda uygun boş grup sınıfı bulunmuyor.</div>
                                            )}
                                        </SelectContent>
                                    </Select>
                                    <div className="mt-4 p-4 bg-amber-50 border border-amber-200 rounded-xl flex gap-3 items-start shadow-sm">
                                        <AlertCircle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
                                        <p className="text-xs text-amber-800 font-medium leading-relaxed">Bu işlem ile 4 haftalık toplu ders ataması yapmış olacaksınız. Grup derslerini daha sonra değiştirmek isterseniz lütfen WhatsApp üzerinden bizimle iletişime geçin.</p>
                                    </div>
                                </div>
                            )}

                             {selectedPackageToAssign && !selectedPackageToAssign.startsWith('grup') && (
                                <div className='space-y-3 pt-2'>
                                    <div className="flex justify-between items-center">
                                        <label className='text-sm font-bold text-slate-700 uppercase tracking-widest'>Atanacak Ders Sayısı</label>
                                        <Badge variant="outline" className="font-black text-primary border-primary/20">{amountToAssign} / {lessonsInSelectedPackage}</Badge>
                                    </div>
                                    <div className="flex items-center gap-4 bg-slate-50 p-4 rounded-xl border border-slate-100">
                                        <Button 
                                            variant="outline" 
                                            size="icon" 
                                            type="button"
                                            className="h-10 w-10 shrink-0 bg-white"
                                            onClick={(e) => { e.preventDefault(); e.stopPropagation(); setAmountToAssign(Math.max(1, amountToAssign - 1)); }}
                                            disabled={amountToAssign <= 1}
                                        >
                                            -
                                        </Button>
                                        <div className="flex-1 text-center font-black text-2xl text-slate-800">
                                            {amountToAssign}
                                        </div>
                                        <Button 
                                            variant="outline" 
                                            size="icon" 
                                            type="button"
                                            className="h-10 w-10 shrink-0 bg-white"
                                            onClick={(e) => { e.preventDefault(); e.stopPropagation(); setAmountToAssign(Math.min(lessonsInSelectedPackage, amountToAssign + 1)); }}
                                            disabled={amountToAssign >= lessonsInSelectedPackage}
                                        >
                                            +
                                        </Button>
                                    </div>
                                    <p className='text-[10px] text-slate-400 font-medium italic'>* Paketi çocuklarınız arasında paylaştırabilirsiniz.</p>
                                </div>
                             )}

                             {selectedPackageToAssign && !selectedPackageToAssign.startsWith('grup') && (
                                <div className="font-bold p-4 bg-emerald-50 text-emerald-800 rounded-xl flex items-center justify-between border border-emerald-100">
                                    <span>Atanacak Toplam Kredi:</span>
                                    <Badge className="bg-emerald-500 text-white border-none py-1">{amountToAssign} Ders</Badge>
                                </div>
                             )}
                        </div>
                        <AlertDialogFooter className="pt-2">
                            <AlertDialogCancel className="h-12 rounded-xl font-bold border-slate-200 w-full sm:w-auto">İptal</AlertDialogCancel>
                            <AlertDialogAction onClick={handleAssignPackage} disabled={isAssigning || !selectedPackageToAssign || !childToAssign || (selectedPackageToAssign.startsWith('grup') && !selectedGroupPackageId)} className="h-12 w-full sm:w-auto rounded-xl font-bold bg-primary text-white shadow-md">
                                {isAssigning && <Loader2 className='animate-spin mr-2 h-5 w-5' />}
                                {selectedPackageToAssign.startsWith('grup') ? 'Gruba Kaydet' : 'Kursu Tanımla'}
                            </AlertDialogAction>
                        </AlertDialogFooter>
                    </AlertDialogContent>
                </AlertDialog>

                {/* Grup Sınıfı Seçim Dialogu */}
                <Dialog open={isGroupAssignDialogOpen} onOpenChange={setIsGroupAssignDialogOpen}>
                    <DialogContent className="sm:max-w-[425px] rounded-3xl p-0 overflow-hidden border-0 shadow-2xl">
                        <div className="bg-gradient-to-br from-purple-500 to-indigo-600 p-8 text-white text-center relative overflow-hidden">
                            <div className="absolute inset-0 bg-[url('/noise.png')] opacity-10 mix-blend-overlay"></div>
                            <div className="absolute top-0 right-0 w-32 h-32 bg-white/10 rounded-full blur-3xl -mr-16 -mt-16"></div>
                            <DialogHeader>
                                <DialogTitle className="text-2xl font-black mb-2 relative z-10 flex flex-col items-center gap-3">
                                    <div className="w-16 h-16 rounded-full bg-white/20 flex items-center justify-center backdrop-blur-md">
                                        <Users className="w-8 h-8 text-white" />
                                    </div>
                                    Grup Sınıfı Seçin
                                </DialogTitle>
                                <DialogDescription className="text-purple-100 font-medium relative z-10">
                                    Satın aldığınız grup dersi hakkınızı kullanmak için bir sınıf ve öğrenci seçin.
                                </DialogDescription>
                            </DialogHeader>
                        </div>
                        <div className="p-8 bg-slate-50 space-y-6">
                            <div>
                                <label className='text-sm font-bold text-slate-700 uppercase tracking-widest'>Öğrenci</label>
                                <Select value={childToAssign} onValueChange={setChildToAssign}>
                                    <SelectTrigger className="mt-2 h-14 rounded-xl border-slate-200 bg-white font-semibold focus:ring-purple-500">
                                        <SelectValue placeholder="Çocuk Seçin" />
                                    </SelectTrigger>
                                    <SelectContent className="rounded-xl border-none shadow-xl">
                                        {children && children.map((child: any) => (
                                             <SelectItem key={child.id} value={child.id} className="py-3 font-semibold text-slate-700">{child.firstName}</SelectItem>
                                        ))}
                                    </SelectContent>
                                </Select>
                            </div>
                            
                            <div>
                                <label className='text-sm font-bold text-slate-700 uppercase tracking-widest'>Uygun Grup Sınıfları</label>
                                <Select value={selectedGroupPackageId} onValueChange={setSelectedGroupPackageId}>
                                    <SelectTrigger className="mt-2 h-14 rounded-xl border-slate-200 bg-white font-semibold focus:ring-purple-500">
                                        <SelectValue placeholder="Sınıf Seçin" />
                                    </SelectTrigger>
                                    <SelectContent className="rounded-xl border-none shadow-xl">
                                        {availableGroupPackages?.filter((p: any) => p.enrolledCount < p.capacity).map((pkg: any) => {
                                             const firstSession = availableGroupSessions?.find((s: any) => s.packageId === pkg.id && s.startTime);
                                             let scheduleText = '';
                                             if (firstSession) {
                                                 try {
                                                     scheduleText = ` - ${formatInTimeZone(firstSession.startTime.toDate(), Intl.DateTimeFormat().resolvedOptions().timeZone, "d MMMM EEEE HH:mm", { locale: tr })}`;
                                                 } catch (e) {
                                                     scheduleText = '';
                                                 }
                                             }
                                             return (
                                                 <SelectItem key={pkg.id} value={pkg.id} className="py-3 font-semibold text-purple-900">
                                                    {pkg.title}{scheduleText} (Kontenjan: {pkg.capacity - pkg.enrolledCount} boş)
                                                 </SelectItem>
                                             );
                                        })}
                                        {(!availableGroupPackages || availableGroupPackages.filter((p: any) => p.enrolledCount < p.capacity).length === 0) && (
                                            <div className="p-4 text-sm text-slate-500 italic text-center">Şu anda uygun boş grup sınıfı bulunmuyor.</div>
                                        )}
                                    </SelectContent>
                                </Select>
                            </div>

                            <div className="p-4 bg-amber-50 border border-amber-200 rounded-xl flex gap-3 items-start shadow-sm">
                                <AlertCircle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
                                <p className="text-xs text-amber-800 font-medium leading-relaxed">Bu işlem ile 4 haftalık toplu ders ataması yapmış olacaksınız. Grup derslerini daha sonra değiştirmek isterseniz lütfen WhatsApp üzerinden bizimle iletişime geçin.</p>
                            </div>

                            <Button 
                                onClick={handleAssignPackage} 
                                disabled={isAssigning || !childToAssign || !selectedGroupPackageId}
                                className="w-full h-14 rounded-xl bg-purple-600 hover:bg-purple-700 text-white font-bold text-lg shadow-lg shadow-purple-200"
                            >
                                {isAssigning ? <Loader2 className="w-6 h-6 animate-spin" /> : 'Sınıfa Katıl'}
                            </Button>
                        </div>
                    </DialogContent>
                </Dialog>
        </div>
    );
}

export const dynamic = 'force-dynamic';

export default function PaketlerimPage() {
    return (
        <Suspense fallback={<div className="flex items-center justify-center min-h-screen"><Loader2 className="h-8 w-8 animate-spin text-primary" /></div>}>
            <PaketlerimPageContent />
        </Suspense>
    );
}
