import axios from 'axios';
import {Link,useNavigate} from 'react-router-dom';
import AccountRecovery from '../../components/AccountRecovery';
import AuthLayout from '../../components/layout/AuthLayout';
import {t,useLocale} from '../../i18n/index.js';
const api=axios.create({baseURL:import.meta.env.VITE_API_URL||'/api/admin',withCredentials:true});
export default function ForgotPasswordPage(){useLocale();const navigate=useNavigate();return <AuthLayout title={t('Recover your account')}><AccountRecovery api={api} initialOpen onCancel={()=>navigate("/")}/><Link to="/">{t('Login')}</Link></AuthLayout>;}
