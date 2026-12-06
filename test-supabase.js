// Test Supabase connection
import { supabase } from './src/lib/supabase';

async function testConnection() {
  try {
    console.log('Testing Supabase connection...');
    
    // Test users table
    const { data: users, error: usersError } = await supabase
      .from('users')
      .select('*')
      .limit(1);
    
    if (usersError) {
      console.error('Users table error:', usersError);
    } else {
      console.log('Users table accessible, found', users?.length || 0, 'users');
    }
    
    // Test tables table
    const { data: tables, error: tablesError } = await supabase
      .from('tables')
      .select('*')
      .limit(1);
    
    if (tablesError) {
      console.error('Tables table error:', tablesError);
    } else {
      console.log('Tables table accessible, found', tables?.length || 0, 'tables');
    }
    
    // Test menu_items table
    const { data: menuItems, error: menuError } = await supabase
      .from('menu_items')
      .select('*')
      .limit(1);
    
    if (menuError) {
      console.error('Menu items table error:', menuError);
    } else {
      console.log('Menu items table accessible, found', menuItems?.length || 0, 'items');
    }
    
    // Test table_pins table
    const { data: pins, error: pinsError } = await supabase
      .from('table_pins')
      .select('*')
      .limit(1);
    
    if (pinsError) {
      console.error('Table pins error:', pinsError);
    } else {
      console.log('Table pins accessible, found', pins?.length || 0, 'pins');
    }
    
  } catch (error) {
    console.error('Connection test failed:', error);
  }
}

testConnection();
